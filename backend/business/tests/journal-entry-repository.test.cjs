const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');

const { initializeBusinessSchema } = require('../database/business-schema.cjs');

const { createCompanyRepository } = require('../settings/company-repository.cjs');

const { createCustomerRepository } = require('../customers/customer-repository.cjs');

const { createAccountingInitializer } = require('../accounting/accounting-initializer.cjs');

const { createAccountRepository } = require('../accounting/account-repository.cjs');

const { createJournalRepository } = require('../accounting/journal-repository.cjs');

const { createJournalEntryRepository } = require('../accounting/journal-entry-repository.cjs');

test('Double-entry accounting engine', () => {
  const db = new DatabaseSync(':memory:');

  try {
    db.exec('PRAGMA foreign_keys = ON');

    initializeBusinessSchema(db);

    const companies = createCompanyRepository(db);
    const customers = createCustomerRepository(db);
    const accounting = createAccountingInitializer(db);
    const accounts = createAccountRepository(db);
    const journals = createJournalRepository(db);
    const entries = createJournalEntryRepository(db);

    const company = companies.initialize(1);

    accounting.initialize(company.id);

    const customer = customers.create(company.id, {
      name: 'Accounting Test Customer',
    });

    const receivable = accounts.getByCode(company.id, '110000');

    const income = accounts.getByCode(company.id, '410000');

    const journal = journals.list(company.id).find((item) => item.code === 'MISC');

    const input = {
      journal_id: journal.id,
      entry_date: '2026-12-04',
      reference: 'TEST-001',
      description: 'Accounting services test',
      currency: 'MVR',

      lines: [
        {
          account_id: receivable.id,
          customer_id: customer.id,
          debit_minor: 550000,
          maturity_date: '2027-01-03',
        },
        {
          account_id: income.id,
          customer_id: customer.id,
          credit_minor: 550000,
        },
      ],
    };

    // Balanced journal entry.

    const entry = entries.post(company.id, input);

    assert.equal(entry.status, 'posted');
    assert.equal(entry.lines.length, 2);

    assert.equal(entry.entry_number, 'MISC/JE/2026/00001');

    // Verify totals.

    const listed = entries.list(company.id)[0];

    assert.equal(listed.total_debit_minor, 550000);
    assert.equal(listed.total_credit_minor, 550000);

    // Reject unbalanced entries.

    assert.throws(() => {
      entries.post(company.id, {
        ...input,
        lines: [
          input.lines[0],
          {
            ...input.lines[1],
            credit_minor: 100000,
          },
        ],
      });
    }, /not balanced/);

    // Reject missing customer on receivable account.

    assert.throws(() => {
      entries.post(company.id, {
        ...input,
        lines: [
          {
            ...input.lines[0],
            customer_id: null,
          },
          input.lines[1],
        ],
      });
    }, /Customer is required/);

    // Reject edits to posted entries.

    assert.throws(() => {
      db.prepare(
        `
        UPDATE business_journal_entries
        SET description = ?
        WHERE id = ?
      `,
      ).run('Invalid edit', entry.id);
    });

    // Reject edits to posted lines.

    assert.throws(() => {
      db.prepare(
        `
        UPDATE business_journal_lines
        SET debit_minor = ?
        WHERE id = ?
      `,
      ).run(100, entry.lines[0].id);
    });

    // Accounting period lock.

    db.prepare(
      `
      UPDATE business_accounting_settings
      SET lock_date = ?
      WHERE company_id = ?
    `,
    ).run('2026-12-04', company.id);

    assert.throws(() => {
      entries.post(company.id, input);
    }, /locked/);

    // Company isolation.

    const otherCompany = companies.initialize(2);

    accounting.initialize(otherCompany.id);

    assert.equal(entries.get(otherCompany.id, entry.id), null);

    assert.throws(() => {
      entries.post(otherCompany.id, input);
    });

    // Invalid entries must not be saved.

    assert.equal(entries.list(company.id).length, 1);
  } finally {
    db.close();
  }
});
