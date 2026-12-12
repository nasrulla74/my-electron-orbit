const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');

const { initializeBusinessSchema } = require('../database/business-schema.cjs');

const { createCompanyRepository } = require('../settings/company-repository.cjs');

const { createSequenceRepository } = require('../sequences/sequence-repository.cjs');

test('Document numbering sequences', () => {
  const db = new DatabaseSync(':memory:');

  try {
    db.exec('PRAGMA foreign_keys = ON');

    initializeBusinessSchema(db);

    const companies = createCompanyRepository(db);
    const company = companies.initialize(1);

    const sequences = createSequenceRepository(db);

    assert.equal(sequences.next(company.id, 'customer'), 'CUST-00001');

    assert.equal(sequences.next(company.id, 'customer'), 'CUST-00002');

    assert.match(sequences.next(company.id, 'invoice'), /^INV-\d{4}-00001$/);

    assert.match(sequences.next(company.id, 'invoice'), /^INV-\d{4}-00002$/);

    const other = companies.initialize(2);

    assert.equal(sequences.next(other.id, 'customer'), 'CUST-00001');

    assert.throws(() => {
      sequences.next(company.id, 'invalid');
    });
  } finally {
    db.close();
  }
});
