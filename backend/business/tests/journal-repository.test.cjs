const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');

const { initializeBusinessSchema } = require('../database/business-schema.cjs');

const { createCompanyRepository } = require('../settings/company-repository.cjs');

const { createAccountingInitializer } = require('../accounting/accounting-initializer.cjs');

const { createJournalRepository } = require('../accounting/journal-repository.cjs');

const { createJournalSequence } = require('../accounting/journal-sequence.cjs');

test('Journal management and invoice sequences', () => {
  const db = new DatabaseSync(':memory:');

  try {
    db.exec('PRAGMA foreign_keys = ON');

    initializeBusinessSchema(db);

    const companies = createCompanyRepository(db);
    const accounting = createAccountingInitializer(db);
    const journals = createJournalRepository(db);
    const sequences = createJournalSequence(db);

    const company = companies.initialize(1);

    accounting.initialize(company.id);

    const salesJournals = journals.list(company.id, {
      journal_type: 'sale',
    });

    assert.equal(salesJournals.length, 4);

    const sb = salesJournals.find((journal) => journal.code === 'SB');

    const acc = salesJournals.find((journal) => journal.code === 'ACC');

    // Configure starting sequence.

    sequences.setNextNumber(company.id, sb.id, 'invoice', 2026, 120);

    assert.equal(sequences.next(company.id, sb.id, 'invoice', '2026-12-03'), 'SB/INV/2026/00120');

    assert.equal(sequences.next(company.id, sb.id, 'invoice', '2026-12-04'), 'SB/INV/2026/00121');

    // Separate journal sequences.

    assert.equal(sequences.next(company.id, acc.id, 'invoice', '2026-12-04'), 'ACC/INV/2026/00001');

    // Annual sequence reset.

    assert.equal(sequences.next(company.id, sb.id, 'invoice', '2027-01-01'), 'SB/INV/2027/00001');

    // Separate credit note sequence.

    assert.equal(
      sequences.next(company.id, sb.id, 'credit_note', '2026-12-04'),
      'SB/CN/2026/00001',
    );

    // Prevent reducing sequence.

    assert.throws(() => {
      sequences.setNextNumber(company.id, sb.id, 'invoice', 2026, 100);
    });

    // Prevent changing a used prefix.

    assert.throws(() => {
      journals.update(company.id, sb.id, {
        invoice_prefix: 'NEW',
      });
    });

    // Prevent duplicate prefixes.

    assert.throws(() => {
      journals.create(company.id, {
        code: 'TEST',
        name: 'Test journal',
        journal_type: 'sale',
        invoice_prefix: 'SB',
        default_account_id: sb.default_account_id,
      });
    });

    // Company isolation.

    const otherCompany = companies.initialize(2);

    accounting.initialize(otherCompany.id);

    assert.throws(() => {
      sequences.next(otherCompany.id, sb.id, 'invoice', '2026-12-04');
    });
  } finally {
    db.close();
  }
});
