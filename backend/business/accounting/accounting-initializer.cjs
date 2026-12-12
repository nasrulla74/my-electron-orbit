const { defaultAccounts } = require('./default-accounts.cjs');

const { createAccountRepository } = require('./account-repository.cjs');

function createAccountingInitializer(db) {
  const accounts = createAccountRepository(db);

  function getSettings(companyId) {
    return (
      db
        .prepare(
          `
      SELECT *
      FROM business_accounting_settings
      WHERE company_id = ?
    `,
        )
        .get(companyId) || null
    );
  }

  function initialize(companyId) {
    db.exec('BEGIN IMMEDIATE');

    try {
      const existing = getSettings(companyId);

      if (existing) {
        db.exec('COMMIT');
        return existing;
      }

      const insertAccount = db.prepare(`
        INSERT INTO business_accounts (
          company_id,
          code,
          name,
          account_type,
          reconcile
        )
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT (company_id, code)
        DO NOTHING
      `);

      for (const account of defaultAccounts) {
        insertAccount.run(companyId, ...account);
      }

      function accountId(code, expectedType) {
        const account = accounts.getByCode(companyId, code);

        if (!account || account.status !== 'active' || account.account_type !== expectedType) {
          throw new Error(`Check accounting configuration for account ${code}.`);
        }

        return account.id;
      }

      const receivableId = accountId('110000', 'receivable');

      const incomeId = accountId('400000', 'income');

      const taxId = accountId('220000', 'tax_payable');

      function createJournal(code, name, type, prefix, defaultAccount, currency = null) {
        db.prepare(
          `
          INSERT INTO business_journals (
            company_id,
            code,
            name,
            journal_type,
            invoice_prefix,
            default_account_id,
            currency
          )
          VALUES (?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT (company_id, code)
          DO NOTHING
        `,
        ).run(companyId, code, name, type, prefix, defaultAccount, currency);

        const journal = db
          .prepare(
            `
          SELECT *
          FROM business_journals
          WHERE company_id = ?
          AND code = ?
        `,
          )
          .get(companyId, code);

        if (journal.journal_type !== type || journal.status !== 'active') {
          throw new Error(`Check journal configuration: ${code}.`);
        }

        return journal.id;
      }

      const salesJournalId = createJournal('SALES', 'General Sales', 'sale', 'SALES', incomeId);

      createJournal('ACC', 'Accounting Services', 'sale', 'ACC', accountId('410000', 'income'));

      createJournal('SB', 'Shared Accommodation', 'sale', 'SB', accountId('420000', 'income'));

      createJournal('IT', 'IT Services', 'sale', 'IT', accountId('430000', 'income'));

      createJournal(
        'BML-MVR',
        'Bank of Maldives - MVR',
        'bank',
        null,
        accountId('101100', 'bank'),
        'MVR',
      );

      createJournal(
        'BML-USD',
        'Bank of Maldives - USD',
        'bank',
        null,
        accountId('101200', 'bank'),
        'USD',
      );

      createJournal('CASH', 'Cash', 'cash', null, accountId('101000', 'cash'), 'MVR');

      createJournal('MISC', 'Miscellaneous Operations', 'general', null, null);

      db.prepare(
        `
        INSERT INTO business_accounting_settings (
          company_id,
          receivable_account_id,
          sales_income_account_id,
          tax_payable_account_id,
          sales_journal_id
        )
        VALUES (?, ?, ?, ?, ?)
      `,
      ).run(companyId, receivableId, incomeId, taxId, salesJournalId);

      const settings = getSettings(companyId);

      db.exec('COMMIT');

      return settings;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  return {
    initialize,
    getSettings,
  };
}

module.exports = {
  createAccountingInitializer,
};
