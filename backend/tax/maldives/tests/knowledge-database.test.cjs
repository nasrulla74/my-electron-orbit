const test = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');

const { initializeAgentDatabase } = require('../../../agents/agent-database.cjs');

const { registerBuiltinAgents } = require('../../../agents/agent-registry.cjs');

test('MIRA knowledge database initializes correctly', () => {
  const db = new DatabaseSync(':memory:');

  try {
    db.exec(`
      PRAGMA foreign_keys = ON;

      CREATE TABLE users (
        id INTEGER PRIMARY KEY
      );

      CREATE TABLE invoice_connections (
        id TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id)
      );
    `);

    initializeAgentDatabase(db);
    registerBuiltinAgents(db);

    initializeAgentDatabase(db);
    registerBuiltinAgents(db);

    const tables = db
      .prepare(
        `
      SELECT name
      FROM sqlite_master
      WHERE type = 'table'
        AND name LIKE 'tax_knowledge_%'
    `,
      )
      .all();

    assert.equal(tables.length, 5);

    const violations = db
      .prepare(
        `
      PRAGMA foreign_key_check
    `,
      )
      .all();

    assert.equal(violations.length, 0);
  } finally {
    db.close();
  }
});
