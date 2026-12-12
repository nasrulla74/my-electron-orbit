const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');

const { initializeBusinessSchema } = require('../database/business-schema.cjs');

test('Business company schema initializes', () => {
  const db = new DatabaseSync(':memory:');

  try {
    initializeBusinessSchema(db);
    initializeBusinessSchema(db);

    const table = db
      .prepare(
        `
      SELECT name FROM sqlite_master
      WHERE type = 'table'
      AND name = 'business_companies'
    `,
      )
      .get();

    assert.equal(table.name, 'business_companies');
  } finally {
    db.close();
  }
});
