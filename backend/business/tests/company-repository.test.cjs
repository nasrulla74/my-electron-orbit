const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');

const { initializeBusinessSchema } = require('../database/business-schema.cjs');

const { createCompanyRepository } = require('../settings/company-repository.cjs');

test('Company repository', () => {
  const db = new DatabaseSync(':memory:');

  try {
    initializeBusinessSchema(db);

    const companies = createCompanyRepository(db);

    const company = companies.initialize(1);

    assert.equal(company.name, 'APPEUL HOLDINGS PVT. LTD.');

    assert.equal(company.currency, 'MVR');

    const duplicate = companies.initialize(1);

    assert.equal(duplicate.id, company.id);

    const updated = companies.update(1, {
      name: company.name,
      email: 'accounts@example.com',
    });

    assert.equal(updated.email, 'accounts@example.com');

    const otherCompany = companies.initialize(2);

    assert.notEqual(otherCompany.id, company.id);
    assert.equal(otherCompany.email, null);
  } finally {
    db.close();
  }
});
