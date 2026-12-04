const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');

const { initializeBusinessSchema } = require('../database/business-schema.cjs');

test('Accounting schema initializes', () => {
  const db = new DatabaseSync(':memory:');

  try {
    db.exec('PRAGMA foreign_keys = ON');

    initializeBusinessSchema(db);
    initializeBusinessSchema(db);

    const tables = [
      'business_accounts',
      'business_journals',
      'business_accounting_settings',
      'business_journal_entries',
      'business_journal_lines',
      'business_journal_sequences',
    ];

    for (const name of tables) {
      const table = db
        .prepare(
          `
        SELECT name
        FROM sqlite_master
        WHERE type = 'table'
        AND name = ?
      `,
        )
        .get(name);

      assert.equal(table.name, name);
    }

    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  } finally {
    db.close();
  }
});
