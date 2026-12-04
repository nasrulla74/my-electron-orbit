const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');

const { initializeBusinessSchema } = require('../database/business-schema.cjs');

const { createCompanyRepository } = require('../settings/company-repository.cjs');

test('Customer schema initializes', () => {
  const db = new DatabaseSync(':memory:');

  try {
    db.exec('PRAGMA foreign_keys = ON');

    initializeBusinessSchema(db);
    initializeBusinessSchema(db);

    const tables = ['business_customers', 'business_customer_contacts'];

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
  } finally {
    db.close();
  }
});

test('Customer belongs to a valid company', () => {
  const db = new DatabaseSync(':memory:');

  try {
    db.exec('PRAGMA foreign_keys = ON');

    initializeBusinessSchema(db);

    const companies = createCompanyRepository(db);
    const company = companies.initialize(1);

    db.prepare(
      `
      INSERT INTO business_customers (
        company_id,
        customer_number,
        name
      )
      VALUES (?, ?, ?)
    `,
    ).run(company.id, 'CUST-00001', 'Test Customer Pvt. Ltd.');

    const customer = db
      .prepare(
        `
      SELECT *
      FROM business_customers
      WHERE company_id = ?
    `,
      )
      .get(company.id);

    assert.equal(customer.name, 'Test Customer Pvt. Ltd.');
    assert.equal(customer.status, 'active');
    assert.equal(customer.currency, 'MVR');

    assert.throws(() => {
      db.prepare(
        `
        INSERT INTO business_customers (
          company_id,
          customer_number,
          name
        )
        VALUES (?, ?, ?)
      `,
      ).run(999, 'CUST-00002', 'Invalid Customer');
    });
  } finally {
    db.close();
  }
});
