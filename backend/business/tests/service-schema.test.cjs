const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');

const { initializeBusinessSchema } = require('../database/business-schema.cjs');

const { createCompanyRepository } = require('../settings/company-repository.cjs');

test('Service catalogue schema initializes', () => {
  const db = new DatabaseSync(':memory:');

  try {
    db.exec('PRAGMA foreign_keys = ON');

    initializeBusinessSchema(db);
    initializeBusinessSchema(db);

    const tables = ['business_service_categories', 'business_services', 'business_service_prices'];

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

test('Service catalogue and multi-currency pricing', () => {
  const db = new DatabaseSync(':memory:');

  try {
    db.exec('PRAGMA foreign_keys = ON');

    initializeBusinessSchema(db);

    const companies = createCompanyRepository(db);
    const company = companies.initialize(1);

    // Create category.

    const categoryResult = db
      .prepare(
        `
      INSERT INTO business_service_categories (
        company_id,
        name
      )
      VALUES (?, ?)
    `,
      )
      .run(company.id, 'Accounting Services');

    const categoryId = Number(categoryResult.lastInsertRowid);

    // Create service.

    const serviceResult = db
      .prepare(
        `
      INSERT INTO business_services (
        company_id,
        category_id,
        code,
        name,
        item_type,
        unit_of_measure,
        billing_type,
        billing_interval
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `,
      )
      .run(
        company.id,
        categoryId,
        'ACC-001',
        'Basic Accounting and Payroll',
        'service',
        'Month',
        'recurring',
        'monthly',
      );

    const serviceId = Number(serviceResult.lastInsertRowid);

    // Configure MVR price.

    const insertPrice = db.prepare(`
      INSERT INTO business_service_prices (
        company_id,
        service_id,
        currency,
        sale_price_minor
      )
      VALUES (?, ?, ?, ?)
    `);

    insertPrice.run(company.id, serviceId, 'MVR', 550000);

    // Independent USD price for testing.

    insertPrice.run(company.id, serviceId, 'USD', 35000);

    const service = db
      .prepare(
        `
      SELECT *
      FROM business_services
      WHERE id = ?
    `,
      )
      .get(serviceId);

    assert.equal(service.code, 'ACC-001');
    assert.equal(service.billing_interval, 'monthly');

    const prices = db
      .prepare(
        `
      SELECT *
      FROM business_service_prices
      WHERE company_id = ?
      AND service_id = ?
      ORDER BY currency
    `,
      )
      .all(company.id, serviceId);

    assert.equal(prices.length, 2);
    assert.equal(prices[0].sale_price_minor, 550000);
    assert.equal(prices[1].sale_price_minor, 35000);

    // Prevent duplicate currency prices.

    assert.throws(() => {
      insertPrice.run(company.id, serviceId, 'MVR', 600000);
    });

    // Prevent negative prices.

    assert.throws(() => {
      db.prepare(
        `
        UPDATE business_service_prices
        SET sale_price_minor = -100
        WHERE service_id = ?
      `,
      ).run(serviceId);
    });

    // Prevent cross-company price references.

    const otherCompany = companies.initialize(2);

    assert.throws(() => {
      insertPrice.run(otherCompany.id, serviceId, 'MVR', 100000);
    });
  } finally {
    db.close();
  }
});
