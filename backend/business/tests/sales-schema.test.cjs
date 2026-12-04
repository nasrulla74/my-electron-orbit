const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');

const { initializeBusinessSchema } = require('../database/business-schema.cjs');

const { createCompanyRepository } = require('../settings/company-repository.cjs');

const { createCustomerRepository } = require('../customers/customer-repository.cjs');

const { createServiceRepository } = require('../services/service-repository.cjs');

test('Sales schema initializes', () => {
  const db = new DatabaseSync(':memory:');

  try {
    db.exec('PRAGMA foreign_keys = ON');

    initializeBusinessSchema(db);
    initializeBusinessSchema(db);

    const tables = ['business_sales_orders', 'business_sales_order_lines'];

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

test('Sales quotation and service lines', () => {
  const db = new DatabaseSync(':memory:');

  try {
    db.exec('PRAGMA foreign_keys = ON');

    initializeBusinessSchema(db);

    const companies = createCompanyRepository(db);
    const customers = createCustomerRepository(db);
    const services = createServiceRepository(db);

    const company = companies.initialize(1);

    const customer = customers.create(company.id, {
      name: 'Test Customer Pvt. Ltd.',
      currency: 'MVR',
      payment_terms_days: 30,
    });

    const service = services.create(company.id, {
      code: 'ACC-001',
      name: 'Accounting and Payroll',
      mvr_price_minor: 550000,
    });

    const orderResult = db
      .prepare(
        `
      INSERT INTO business_sales_orders (
        company_id,
        customer_id,
        quotation_number,
        customer_name,
        order_date,
        currency,
        payment_terms_days,
        subtotal_minor,
        untaxed_minor,
        total_minor
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
      )
      .run(
        company.id,
        customer.id,
        'QT-2026-00001',
        customer.name,
        '2026-12-04',
        'MVR',
        30,
        550000,
        550000,
        550000,
      );

    const orderId = Number(orderResult.lastInsertRowid);

    const lineResult = db
      .prepare(
        `
      INSERT INTO business_sales_order_lines (
        company_id,
        order_id,
        service_id,
        position,
        service_code,
        service_name,
        quantity_scaled,
        unit_price_minor,
        subtotal_minor,
        untaxed_minor,
        total_minor
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
      )
      .run(
        company.id,
        orderId,
        service.id,
        1,
        service.code,
        service.name,
        1000,
        550000,
        550000,
        550000,
        550000,
      );

    const order = db
      .prepare(
        `
      SELECT *
      FROM business_sales_orders
      WHERE company_id = ?
      AND id = ?
    `,
      )
      .get(company.id, orderId);

    assert.equal(order.status, 'draft');
    assert.equal(order.total_minor, 550000);
    assert.equal(order.order_number, null);

    const line = db
      .prepare(
        `
      SELECT *
      FROM business_sales_order_lines
      WHERE id = ?
    `,
      )
      .get(Number(lineResult.lastInsertRowid));

    assert.equal(line.service_name, service.name);
    assert.equal(line.quantity_scaled, 1000);
    assert.equal(line.total_minor, 550000);

    // Prevent invalid totals.

    assert.throws(() => {
      db.prepare(
        `
        UPDATE business_sales_orders
        SET total_minor = 100
        WHERE id = ?
      `,
      ).run(orderId);
    });

    // Prevent cross-company customer references.

    const otherCompany = companies.initialize(2);

    assert.throws(() => {
      db.prepare(
        `
        INSERT INTO business_sales_orders (
          company_id,
          customer_id,
          quotation_number,
          customer_name,
          order_date
        )
        VALUES (?, ?, ?, ?, ?)
      `,
      ).run(otherCompany.id, customer.id, 'QT-2026-00001', customer.name, '2026-12-04');
    });

    // Historical sales prices remain unchanged.

    services.update(company.id, service.id, {
      mvr_price_minor: 600000,
    });

    const originalLine = db
      .prepare(
        `
      SELECT unit_price_minor
      FROM business_sales_order_lines
      WHERE id = ?
    `,
      )
      .get(Number(lineResult.lastInsertRowid));

    assert.equal(originalLine.unit_price_minor, 550000);
  } finally {
    db.close();
  }
});
