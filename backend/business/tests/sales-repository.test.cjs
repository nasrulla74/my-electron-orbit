const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');

const { initializeBusinessSchema } = require('../database/business-schema.cjs');

const { createCompanyRepository } = require('../settings/company-repository.cjs');

const { createCustomerRepository } = require('../customers/customer-repository.cjs');

const { createServiceRepository } = require('../services/service-repository.cjs');

const { createSalesRepository } = require('../sales/sales-repository.cjs');

test('Sales quotation lifecycle', () => {
  const db = new DatabaseSync(':memory:');

  try {
    db.exec('PRAGMA foreign_keys = ON');

    initializeBusinessSchema(db);

    const companies = createCompanyRepository(db);
    const customers = createCustomerRepository(db);
    const services = createServiceRepository(db);
    const sales = createSalesRepository(db);

    const company = companies.initialize(1);

    const customer = customers.create(company.id, {
      name: 'Test Customer Pvt. Ltd.',
      payment_terms_days: 30,
    });

    const service = services.create(company.id, {
      code: 'ACC-001',
      name: 'Basic Accounting and Payroll',
      mvr_price_minor: 550000,
    });

    // Create quotation

    const quotation = sales.create(company.id, {
      customer_id: customer.id,
      currency: 'MVR',

      lines: [
        {
          service_id: service.id,
          quantity_scaled: 2000,
          discount_bps: 500,
          tax_bps: 800,
        },
      ],
    });

    assert.match(quotation.quotation_number, /^QT-\d{4}-00001$/);

    assert.equal(quotation.status, 'draft');
    assert.equal(quotation.payment_terms_days, 30);
    assert.equal(quotation.lines.length, 1);
    assert.equal(quotation.total_minor, 1128600);

    // Historical price

    services.update(company.id, service.id, {
      mvr_price_minor: 600000,
    });

    assert.equal(sales.get(company.id, quotation.id).lines[0].unit_price_minor, 550000);

    // Edit quotation

    const updated = sales.update(company.id, quotation.id, {
      notes: 'Updated quotation',
    });

    assert.equal(updated.notes, 'Updated quotation');
    assert.equal(updated.total_minor, 1128600);

    // Mark as sent

    const sent = sales.markSent(company.id, quotation.id);

    assert.equal(sent.status, 'sent');

    // Confirm sales order

    const confirmed = sales.confirm(company.id, quotation.id);

    assert.equal(confirmed.status, 'confirmed');

    assert.match(confirmed.order_number, /^SO-\d{4}-00001$/);

    // Prevent confirmed order editing

    assert.throws(() => {
      sales.update(company.id, confirmed.id, {
        notes: 'Invalid change',
      });
    });

    // Prevent duplicate confirmation

    assert.throws(() => {
      sales.confirm(company.id, confirmed.id);
    });

    // Customer filter

    assert.equal(
      sales.list(company.id, {
        customer_id: customer.id,
      }).length,
      1,
    );

    // Company isolation

    const otherCompany = companies.initialize(2);

    assert.equal(sales.get(otherCompany.id, quotation.id), null);

    assert.throws(() => {
      sales.confirm(otherCompany.id, quotation.id);
    });

    // Cancel order

    const cancelled = sales.cancel(company.id, quotation.id);

    assert.equal(cancelled.status, 'cancelled');

    // Reject empty quotation

    assert.throws(() => {
      sales.create(company.id, {
        customer_id: customer.id,
        lines: [],
      });
    });

    // Manual service line

    const manual = sales.create(company.id, {
      customer_id: customer.id,

      lines: [
        {
          service_name: 'Consultation',
          quantity_scaled: 1000,
          unit_price_minor: 200000,
        },
      ],
    });

    assert.equal(manual.total_minor, 200000);

    assert.equal(sales.list(company.id).length, 2);
  } finally {
    db.close();
  }
});
