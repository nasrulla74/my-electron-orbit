const test = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');

const { initializeAgentDatabase } = require('../agent-database.cjs');

const { registerBuiltinAgents, ACCOUNTANT_AGENT_ID } = require('../agent-registry.cjs');

const { listAgentTools } = require('../agent-permissions.cjs');

function createDatabase() {
  const db = new DatabaseSync(':memory:');

  db.exec(`
    PRAGMA foreign_keys = ON;

    CREATE TABLE users (
      id INTEGER PRIMARY KEY
    );

    CREATE TABLE invoice_connections (
      id TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id)
    );

    INSERT INTO users (id) VALUES (1), (2);
  `);

  initializeAgentDatabase(db);
  registerBuiltinAgents(db);

  return db;
}

test('Appeul Accountant is registered correctly', () => {
  const db = createDatabase();

  try {
    const agent = db
      .prepare(
        `
      SELECT *
      FROM agents
      WHERE id = ?
    `,
      )
      .get(ACCOUNTANT_AGENT_ID);

    assert.ok(agent);
    assert.equal(agent.name, 'Appeul Accountant');
    assert.equal(agent.jurisdiction, 'Maldives');
    assert.equal(agent.is_builtin, 1);
    assert.ok(agent.system_prompt.length > 100);
  } finally {
    db.close();
  }
});

test('Agent registration does not create duplicates', () => {
  const db = createDatabase();

  try {
    registerBuiltinAgents(db);
    registerBuiltinAgents(db);

    const result = db
      .prepare(
        `
      SELECT COUNT(*) AS total
      FROM agents
      WHERE id = ?
    `,
      )
      .get(ACCOUNTANT_AGENT_ID);

    assert.equal(result.total, 1);
  } finally {
    db.close();
  }
});

test('MIRA knowledge source remains pending verification', () => {
  const db = createDatabase();

  try {
    const source = db
      .prepare(
        `
      SELECT *
      FROM agent_knowledge_sources
      WHERE agent_id = ?
  AND source_url = 'https://www.mira.gov.mv/'
    `,
      )
      .get(ACCOUNTANT_AGENT_ID);

    assert.ok(source);
    assert.equal(source.source_url, 'https://www.mira.gov.mv/');
    assert.equal(source.status, 'pending');
  } finally {
    db.close();
  }
});

test('New agent configurations are disabled by default', () => {
  const db = createDatabase();

  try {
    db.prepare(
      `
      INSERT INTO agent_configs (
        id, user_id, agent_id
      ) VALUES (?, ?, ?)
    `,
    ).run('config-1', 1, ACCOUNTANT_AGENT_ID);

    const config = db
      .prepare(
        `
      SELECT *
      FROM agent_configs
      WHERE id = ?
    `,
      )
      .get('config-1');

    assert.equal(config.enabled, 0);
    assert.equal(config.provider, '');
    assert.equal(config.model, '');
  } finally {
    db.close();
  }
});

test('Agent configurations are stored separately per user', () => {
  const db = createDatabase();

  try {
    const insert = db.prepare(`
      INSERT INTO agent_configs (
        id, user_id, agent_id,
        provider, model, enabled
      ) VALUES (?, ?, ?, ?, ?, ?)
    `);

    insert.run('config-1', 1, ACCOUNTANT_AGENT_ID, 'openai', 'test-model-1', 1);

    insert.run('config-2', 2, ACCOUNTANT_AGENT_ID, 'anthropic', 'test-model-2', 0);

    const find = db.prepare(`
      SELECT *
      FROM agent_configs
      WHERE user_id = ?
        AND agent_id = ?
    `);

    const first = find.get(1, ACCOUNTANT_AGENT_ID);
    const second = find.get(2, ACCOUNTANT_AGENT_ID);

    assert.equal(first.provider, 'openai');
    assert.equal(first.enabled, 1);

    assert.equal(second.provider, 'anthropic');
    assert.equal(second.enabled, 0);
    assert.notEqual(first.id, second.id);
  } finally {
    db.close();
  }
});

test('Agent tools are unavailable by default', () => {
  const tools = listAgentTools();

  assert.ok(tools.length > 0);

  for (const tool of tools) {
    assert.equal(tool.available, false);
  }
});

test('Financial execution tools require approval', () => {
  const tools = listAgentTools();

  const restrictedTools = ['accounting.write', 'reconciliation.execute', 'tax.submit'];

  for (const name of restrictedTools) {
    const tool = tools.find((item) => item.name === name);

    assert.ok(tool);
    assert.equal(tool.approval_required, true);
    assert.equal(tool.available, false);
  }
});
