const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');

const { initializeBusinessSchema } = require('../database/business-schema.cjs');

const { createCompanyRepository } = require('../settings/company-repository.cjs');

const { createCustomerRepository } = require('../customers/customer-repository.cjs');

const { createServiceRepository } = require('../services/service-repository.cjs');

const { createSalesRepository } = require('../sales/sales-repository.cjs');

const { createInvoiceRepository } = require('../invoices/invoice-repository.cjs');

const { createSalesInvoiceService } = require('../invoices/sales-invoice-service.cjs');

test('Convert confirmed sales order into invoice', () => {
  const db = new DatabaseSync(':memory:');

  try {
    db.exec('PRAGMA foreign_keys = ON');

    initializeBusinessSchema(db);

    const companies = createCompanyRepository(db);
    const customers = createCustomerRepository(db);
    const services = createServiceRepository(db);
    const sales = createSalesRepository(db);
    const invoices = createInvoiceRepository(db);

    const conversion = createSalesInvoiceService(db);

    const company = companies.initialize(1);

    const customer = customers.create(company.id, {
      name: 'Test Company Pvt. Ltd.',
      payment_terms_days: 30,
    });

    const service = services.create(company.id, {
      code: 'ACC-001',
      name: 'Accounting and Payroll',
      mvr_price_minor: 550000,
    });

    const quotation = sales.create(company.id, {
      customer_id: customer.id,

      lines: [
        {
          service_id: service.id,
          quantity_scaled: 2000,
          discount_bps: 500,
          tax_bps: 800,
        },
      ],
    });

    // Draft quotations cannot be invoiced.

    assert.throws(() => {
      conversion.createFromSalesOrder(company.id, quotation.id);
    });

    const order = sales.confirm(company.id, quotation.id);

    // Change catalogue price after confirmation.

    services.update(company.id, service.id, {
      mvr_price_minor: 600000,
    });

    const result = conversion.createFromSalesOrder(company.id, order.id, {
      invoice_date: '2026-12-04',
    });

    assert.equal(result.created, true);

    const invoice = result.invoice;

    assert.equal(invoice.status, 'draft');
    assert.equal(invoice.invoice_number, null);
    assert.equal(invoice.sales_order_id, order.id);
    assert.equal(invoice.origin_reference, order.order_number);

    assert.equal(invoice.customer_id, customer.id);
    assert.equal(invoice.total_minor, order.total_minor);

    assert.equal(invoice.lines[0].unit_price_minor, 550000);

    assert.equal(invoice.total_minor, 1128600);
    assert.equal(invoice.due_date, '2027-01-03');

    // Prevent duplicate invoicing.

    const duplicate = conversion.createFromSalesOrder(company.id, order.id);

    assert.equal(duplicate.created, false);
    assert.equal(duplicate.invoice.id, invoice.id);

    assert.equal(invoices.list(company.id).length, 1);

    // Sales order displays linked invoice.

    assert.equal(sales.get(company.id, order.id).invoice.id, invoice.id);

    // Prevent sales order cancellation.

    assert.throws(() => {
      sales.cancel(company.id, order.id);
    });

    // Company isolation.

    const otherCompany = companies.initialize(2);

    assert.throws(() => {
      conversion.createFromSalesOrder(otherCompany.id, order.id);
    });

    // Cancel draft invoice and create replacement.

    invoices.cancel(company.id, invoice.id);

    const replacement = conversion.createFromSalesOrder(company.id, order.id);

    assert.equal(replacement.created, true);

    assert.notEqual(replacement.invoice.id, invoice.id);
  } finally {
    db.close();
  }
});
