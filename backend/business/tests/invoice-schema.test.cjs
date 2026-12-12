const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');

const { initializeBusinessSchema } = require('../database/business-schema.cjs');

const { createCompanyRepository } = require('../settings/company-repository.cjs');

const { createCustomerRepository } = require('../customers/customer-repository.cjs');

const { createSalesRepository } = require('../sales/sales-repository.cjs');

test('Invoice schema initializes', () => {
  const db = new DatabaseSync(':memory:');

  try {
    db.exec('PRAGMA foreign_keys = ON');

    initializeBusinessSchema(db);
    initializeBusinessSchema(db);

    const tables = ['business_invoices', 'business_invoice_lines'];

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

test('Customer invoice and invoice lines', () => {
  const db = new DatabaseSync(':memory:');

  try {
    db.exec('PRAGMA foreign_keys = ON');

    initializeBusinessSchema(db);

    const companies = createCompanyRepository(db);
    const customers = createCustomerRepository(db);

    const company = companies.initialize(1);

    const customer = customers.create(company.id, {
      name: 'Test Customer Pvt. Ltd.',
      payment_terms_days: 30,
    });

    const result = db
      .prepare(
        `
      INSERT INTO business_invoices (
        company_id,
        customer_id,
        customer_name,
        invoice_date,
        due_date,
        currency,
        subtotal_minor,
        untaxed_minor,
        total_minor
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
      )
      .run(
        company.id,
        customer.id,
        customer.name,
        '2026-12-04',
        '2027-01-03',
        'MVR',
        550000,
        550000,
        550000,
      );

    const invoiceId = Number(result.lastInsertRowid);

    db.prepare(
      `
      INSERT INTO business_invoice_lines (
        company_id,
        invoice_id,
        service_name,
        quantity_scaled,
        unit_price_minor,
        subtotal_minor,
        untaxed_minor,
        total_minor
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `,
    ).run(
      company.id,
      invoiceId,
      'Basic Accounting and Payroll',
      1000,
      550000,
      550000,
      550000,
      550000,
    );

    const invoice = db
      .prepare(
        `
      SELECT *
      FROM business_invoices
      WHERE company_id = ?
      AND id = ?
    `,
      )
      .get(company.id, invoiceId);

    assert.equal(invoice.status, 'draft');
    assert.equal(invoice.invoice_number, null);
    assert.equal(invoice.total_minor, 550000);

    // Prevent posting without an invoice number.

    assert.throws(() => {
      db.prepare(
        `
        UPDATE business_invoices
        SET status = 'posted'
        WHERE id = ?
      `,
      ).run(invoiceId);
    });

    // Prevent invalid invoice totals.

    assert.throws(() => {
      db.prepare(
        `
        UPDATE business_invoices
        SET total_minor = 100
        WHERE id = ?
      `,
      ).run(invoiceId);
    });

    // Prevent invalid due dates.

    assert.throws(() => {
      db.prepare(
        `
        UPDATE business_invoices
        SET due_date = '2026-01-01'
        WHERE id = ?
      `,
      ).run(invoiceId);
    });

    // Prevent cross-company customer references.

    const otherCompany = companies.initialize(2);

    assert.throws(() => {
      db.prepare(
        `
        INSERT INTO business_invoices (
          company_id,
          customer_id,
          customer_name,
          invoice_date,
          due_date
        )
        VALUES (?, ?, ?, ?, ?)
      `,
      ).run(otherCompany.id, customer.id, customer.name, '2026-12-04', '2027-01-03');
    });
  } finally {
    db.close();
  }
});

test('Prevent duplicate invoices for a sales order', () => {
  const db = new DatabaseSync(':memory:');

  try {
    db.exec('PRAGMA foreign_keys = ON');

    initializeBusinessSchema(db);

    const companies = createCompanyRepository(db);
    const customers = createCustomerRepository(db);
    const sales = createSalesRepository(db);

    const company = companies.initialize(1);

    const customer = customers.create(company.id, {
      name: 'Sales Customer',
    });

    const quotation = sales.create(company.id, {
      customer_id: customer.id,

      lines: [
        {
          service_name: 'Accounting services',
          quantity_scaled: 1000,
          unit_price_minor: 550000,
        },
      ],
    });

    const order = sales.confirm(company.id, quotation.id);

    const insertInvoice = db.prepare(`
      INSERT INTO business_invoices (
        company_id,
        customer_id,
        sales_order_id,
        customer_name,
        invoice_date,
        due_date
      )
      VALUES (?, ?, ?, ?, ?, ?)
    `);

    const result = insertInvoice.run(
      company.id,
      customer.id,
      order.id,
      customer.name,
      '2026-12-04',
      '2027-01-03',
    );

    // Reject a second active invoice.

    assert.throws(() => {
      insertInvoice.run(
        company.id,
        customer.id,
        order.id,
        customer.name,
        '2026-12-04',
        '2027-01-03',
      );
    });

    // Permit replacement after draft cancellation.

    db.prepare(
      `
      UPDATE business_invoices
      SET status = 'cancelled'
      WHERE id = ?
    `,
    ).run(Number(result.lastInsertRowid));

    assert.doesNotThrow(() => {
      insertInvoice.run(
        company.id,
        customer.id,
        order.id,
        customer.name,
        '2026-12-04',
        '2027-01-03',
      );
    });
  } finally {
    db.close();
  }
});
