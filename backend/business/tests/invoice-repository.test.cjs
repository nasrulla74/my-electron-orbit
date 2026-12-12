const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');

const { initializeBusinessSchema } = require('../database/business-schema.cjs');

const { createCompanyRepository } = require('../settings/company-repository.cjs');

const { createCustomerRepository } = require('../customers/customer-repository.cjs');

const { createServiceRepository } = require('../services/service-repository.cjs');

const { createInvoiceRepository } = require('../invoices/invoice-repository.cjs');

test('Direct invoice lifecycle', () => {
  const db = new DatabaseSync(':memory:');

  try {
    db.exec('PRAGMA foreign_keys = ON');

    initializeBusinessSchema(db);

    const companies = createCompanyRepository(db);
    const customers = createCustomerRepository(db);
    const services = createServiceRepository(db);
    const invoices = createInvoiceRepository(db);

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

    // Create draft invoice.

    const invoice = invoices.create(company.id, {
      customer_id: customer.id,
      invoice_date: '2026-12-04',

      lines: [
        {
          service_id: service.id,
          quantity_scaled: 1000,
        },
      ],
    });

    assert.equal(invoice.status, 'draft');
    assert.equal(invoice.invoice_number, null);
    assert.equal(invoice.total_minor, 550000);
    assert.equal(invoice.due_date, '2027-01-03');
    assert.equal(invoice.lines.length, 1);

    // Update draft.

    const updated = invoices.update(company.id, invoice.id, {
      payment_terms_days: 15,
      notes: 'Monthly accounting services',
    });

    assert.equal(updated.due_date, '2026-12-19');

    assert.equal(updated.notes, 'Monthly accounting services');

    // Preserve historical pricing.

    services.update(company.id, service.id, {
      mvr_price_minor: 600000,
    });

    assert.equal(invoices.get(company.id, invoice.id).lines[0].unit_price_minor, 550000);

    // Search invoices.

    assert.equal(
      invoices.list(company.id, {
        search: 'Test Customer',
      }).length,
      1,
    );

    // Company isolation.

    const otherCompany = companies.initialize(2);

    assert.equal(invoices.get(otherCompany.id, invoice.id), null);

    assert.throws(() => {
      invoices.update(otherCompany.id, invoice.id, { notes: 'Invalid change' });
    });

    // Cancel draft.

    const cancelled = invoices.cancel(company.id, invoice.id);

    assert.equal(cancelled.status, 'cancelled');

    assert.throws(() => {
      invoices.update(company.id, invoice.id, {
        notes: 'Invalid edit',
      });
    });

    // Create manual invoice.

    const manual = invoices.create(company.id, {
      customer_id: customer.id,

      lines: [
        {
          service_name: 'Consultation services',
          quantity_scaled: 1000,
          unit_price_minor: 200000,
        },
      ],
    });

    assert.equal(manual.total_minor, 200000);

    // Reject empty invoice.

    assert.throws(() => {
      invoices.create(company.id, {
        customer_id: customer.id,
        lines: [],
      });
    });

    // Reject invalid due date.

    assert.throws(() => {
      invoices.create(company.id, {
        customer_id: customer.id,
        invoice_date: '2026-12-04',
        due_date: '2026-12-01',

        lines: [
          {
            service_name: 'Consultation',
            unit_price_minor: 10000,
          },
        ],
      });
    });

    assert.equal(invoices.list(company.id).length, 2);
  } finally {
    db.close();
  }
});
