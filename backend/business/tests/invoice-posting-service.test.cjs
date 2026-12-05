const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');

const { initializeBusinessSchema } = require('../database/business-schema.cjs');

const { createCompanyRepository } = require('../settings/company-repository.cjs');

const { createCustomerRepository } = require('../customers/customer-repository.cjs');

const { createInvoiceRepository } = require('../invoices/invoice-repository.cjs');

const { createInvoicePostingService } = require('../invoices/invoice-posting-service.cjs');

const { createAccountingInitializer } = require('../accounting/accounting-initializer.cjs');

const { createJournalRepository } = require('../accounting/journal-repository.cjs');

const { createJournalSequence } = require('../accounting/journal-sequence.cjs');

const { createJournalEntryRepository } = require('../accounting/journal-entry-repository.cjs');

test('Post customer invoice and generate accounting entry', () => {
  const db = new DatabaseSync(':memory:');

  try {
    db.exec('PRAGMA foreign_keys = ON');

    initializeBusinessSchema(db);

    const companies = createCompanyRepository(db);
    const customers = createCustomerRepository(db);
    const invoices = createInvoiceRepository(db);
    const accounting = createAccountingInitializer(db);
    const journals = createJournalRepository(db);
    const sequences = createJournalSequence(db);
    const entries = createJournalEntryRepository(db);
    const posting = createInvoicePostingService(db);

    const company = companies.initialize(1);

    accounting.initialize(company.id);

    const customer = customers.create(company.id, {
      name: 'Accommodation Test Customer',
    });

    const journal = journals.list(company.id).find((item) => item.code === 'SB');

    sequences.setNextNumber(company.id, journal.id, 'invoice', 2026, 120);

    const invoice = invoices.create(company.id, {
      customer_id: customer.id,
      invoice_date: '2026-12-03',
      currency: 'MVR',

      lines: [
        {
          service_name: 'Shared accommodation with food',
          quantity_scaled: 1000,
          unit_price_minor: 350000,
          tax_bps: 0,
        },
      ],
    });

    const result = posting.post(company.id, invoice.id, {
      journal_id: journal.id,
    });

    const posted = result.invoice;
    const entry = result.journal_entry;

    assert.equal(posted.status, 'posted');

    assert.equal(posted.invoice_number, 'SB/INV/2026/00120');

    assert.equal(posted.journal_id, journal.id);

    assert.equal(posted.journal_entry_id, entry.id);

    assert.equal(entry.status, 'posted');
    assert.equal(entry.lines.length, 2);

    const receivable = entry.lines.find((line) => line.account_code === '110000');

    const revenue = entry.lines.find((line) => line.account_code === '420000');

    assert.equal(receivable.debit_minor, 350000);
    assert.equal(revenue.credit_minor, 350000);

    // Prevent duplicate posting.

    assert.throws(() => {
      posting.post(company.id, invoice.id);
    });

    assert.equal(entries.list(company.id).length, 1);

    // Protect posted invoice.

    assert.throws(() => {
      invoices.update(company.id, invoice.id, {
        notes: 'Invalid modification',
      });
    });

    assert.throws(() => {
      invoices.cancel(company.id, invoice.id);
    });

    // Protect posted invoice lines.

    assert.throws(() => {
      db.prepare(
        `
        UPDATE business_invoice_lines
        SET description = ?
        WHERE invoice_id = ?
      `,
      ).run('Invalid change', invoice.id);
    });

    // Accounting period lock and transaction rollback.

    const secondInvoice = invoices.create(company.id, {
      customer_id: customer.id,
      invoice_date: '2026-12-04',

      lines: [
        {
          service_name: 'Test service',
          unit_price_minor: 100000,
        },
      ],
    });

    db.prepare(
      `
      UPDATE business_accounting_settings
      SET lock_date = ?
      WHERE company_id = ?
    `,
    ).run('2026-12-04', company.id);

    assert.throws(() => {
      posting.post(company.id, secondInvoice.id, { journal_id: journal.id });
    }, /locked/);

    assert.equal(invoices.get(company.id, secondInvoice.id).status, 'draft');

    assert.equal(sequences.getLastNumber(company.id, journal.id, 'invoice', 2026), 120);

    assert.equal(entries.list(company.id).length, 1);

    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  } finally {
    db.close();
  }
});
