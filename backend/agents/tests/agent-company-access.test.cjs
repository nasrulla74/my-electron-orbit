const test = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');

const { initializeAgentDatabase } = require('../agent-database.cjs');

const { registerBuiltinAgents, ACCOUNTANT_AGENT_ID } = require('../agent-registry.cjs');

const { requireCompanyAccess } = require('../agent-company-access.cjs');

function createDatabase() {
  const db = new DatabaseSync(':memory:');

  db.exec(`
    PRAGMA foreign_keys = ON;

    CREATE TABLE users (
      id INTEGER PRIMARY KEY
    );

    CREATE TABLE invoice_connections (
      id TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id),
      revision TEXT NOT NULL
    );

    INSERT INTO users (id)
    VALUES (1), (2);

    INSERT INTO invoice_connections (
      id, user_id, revision
    ) VALUES
      ('connection-1', 1, 'revision-1'),
      ('connection-2', 2, 'revision-1');
  `);

  initializeAgentDatabase(db);
  registerBuiltinAgents(db);

  db.prepare(
    `
    INSERT INTO agent_configs (
      id, user_id, agent_id, enabled
    ) VALUES (?, ?, ?, ?)
  `,
  ).run('config-1', 1, ACCOUNTANT_AGENT_ID, 1);

  db.prepare(
    `
    INSERT INTO agent_companies (
      id,
      config_id,
      connection_id,
      company_id,
      company_name,
      connection_revision,
      enabled
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
  `,
  ).run('assignment-1', 'config-1', 'connection-1', 10, 'Test Company', 'revision-1', 1);

  return db;
}

const context = {
  agent_id: ACCOUNTANT_AGENT_ID,
  connection_id: 'connection-1',
  company_id: 10,
};

test('Authorized company is accessible', () => {
  const db = createDatabase();

  try {
    const company = requireCompanyAccess(db, 1, context);

    assert.equal(company.company_id, 10);
    assert.equal(company.connection_id, 'connection-1');
  } finally {
    db.close();
  }
});

test('Unassigned company is denied', () => {
  const db = createDatabase();

  try {
    assert.throws(() =>
      requireCompanyAccess(db, 1, {
        ...context,
        company_id: 20,
      }),
    );
  } finally {
    db.close();
  }
});

test('Another user cannot access the assignment', () => {
  const db = createDatabase();

  try {
    assert.throws(() => requireCompanyAccess(db, 2, context));
  } finally {
    db.close();
  }
});

test('Different Odoo connection is denied', () => {
  const db = createDatabase();

  try {
    assert.throws(() =>
      requireCompanyAccess(db, 1, {
        ...context,
        connection_id: 'connection-2',
      }),
    );
  } finally {
    db.close();
  }
});

test('Revoked company access is denied', () => {
  const db = createDatabase();

  try {
    db.exec(`
      UPDATE agent_companies
      SET enabled = 0
      WHERE id = 'assignment-1';
    `);

    assert.throws(() => requireCompanyAccess(db, 1, context), /revoked/);
  } finally {
    db.close();
  }
});

test('Disabled agent cannot access company records', () => {
  const db = createDatabase();

  try {
    db.exec(`
      UPDATE agent_configs
      SET enabled = 0
      WHERE id = 'config-1';
    `);

    assert.throws(() => requireCompanyAccess(db, 1, context), /disabled/);
  } finally {
    db.close();
  }
});

test('Changed connection requires reauthorization', () => {
  const db = createDatabase();

  try {
    db.exec(`
      UPDATE invoice_connections
      SET revision = 'revision-2'
      WHERE id = 'connection-1';
    `);

    assert.throws(() => requireCompanyAccess(db, 1, context), /Reauthorize/);
  } finally {
    db.close();
  }
});
