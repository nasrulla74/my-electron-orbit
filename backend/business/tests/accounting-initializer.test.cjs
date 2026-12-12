const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');

const { initializeBusinessSchema } = require('../database/business-schema.cjs');

const { createCompanyRepository } = require('../settings/company-repository.cjs');

const { createAccountRepository } = require('../accounting/account-repository.cjs');

const { createAccountingInitializer } = require('../accounting/accounting-initializer.cjs');

test('Default accounting configuration', () => {
  const db = new DatabaseSync(':memory:');

  try {
    db.exec('PRAGMA foreign_keys = ON');

    initializeBusinessSchema(db);

    const companies = createCompanyRepository(db);
    const accounts = createAccountRepository(db);
    const accounting = createAccountingInitializer(db);

    const company = companies.initialize(1);

    const settings = accounting.initialize(company.id);

    assert.equal(accounts.list(company.id).length, 25);

    const journals = db
      .prepare(
        `
      SELECT *
      FROM business_journals
      WHERE company_id = ?
    `,
      )
      .all(company.id);

    assert.equal(journals.length, 8);

    const receivable = accounts.get(company.id, settings.receivable_account_id);

    assert.equal(receivable.account_type, 'receivable');

    assert.equal(receivable.reconcile, 1);

    const sbJournal = journals.find((journal) => journal.code === 'SB');

    assert.equal(sbJournal.invoice_prefix, 'SB');

    const sbAccount = accounts.get(company.id, sbJournal.default_account_id);

    assert.equal(sbAccount.code, '420000');

    // Reinitialization must not duplicate accounts.

    accounting.initialize(company.id);

    assert.equal(accounts.list(company.id).length, 25);

    // Preserve account customization.

    accounts.update(company.id, sbAccount.id, {
      name: 'Accommodation Revenue',
    });

    accounting.initialize(company.id);

    assert.equal(accounts.get(company.id, sbAccount.id).name, 'Accommodation Revenue');

    // Company isolation.

    const secondCompany = companies.initialize(2);

    accounting.initialize(secondCompany.id);

    assert.equal(accounts.list(secondCompany.id).length, 25);

    assert.equal(accounts.get(secondCompany.id, sbAccount.id), null);

    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  } finally {
    db.close();
  }
});
