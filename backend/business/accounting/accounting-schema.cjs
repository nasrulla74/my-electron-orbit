function initializeAccountingSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS business_accounts (
      id INTEGER PRIMARY KEY,
      company_id INTEGER NOT NULL,

      code TEXT NOT NULL,
      name TEXT NOT NULL,

      account_type TEXT NOT NULL
        CHECK (
          account_type IN (
            'receivable',
            'payable',
            'bank',
            'cash',
            'asset',
            'liability',
            'equity',
            'income',
            'expense',
            'tax_payable'
          )
        ),

      reconcile INTEGER NOT NULL DEFAULT 0
        CHECK (reconcile IN (0, 1)),

      status TEXT NOT NULL DEFAULT 'active'
        CHECK (status IN ('active', 'archived')),

      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

      UNIQUE (company_id, code),
      UNIQUE (company_id, id),

      FOREIGN KEY (company_id)
        REFERENCES business_companies(id)
    );

    CREATE TABLE IF NOT EXISTS business_journals (
      id INTEGER PRIMARY KEY,
      company_id INTEGER NOT NULL,

      code TEXT NOT NULL,
      name TEXT NOT NULL,

      journal_type TEXT NOT NULL
        CHECK (
          journal_type IN (
            'sale',
            'purchase',
            'bank',
            'cash',
            'general'
          )
        ),

      invoice_prefix TEXT,

      default_account_id INTEGER,

      currency TEXT
        CHECK (
          currency IS NULL
          OR currency IN ('MVR', 'USD')
        ),

      status TEXT NOT NULL DEFAULT 'active'
        CHECK (status IN ('active', 'archived')),

      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

      UNIQUE (company_id, code),
      UNIQUE (company_id, id),

      FOREIGN KEY (company_id)
        REFERENCES business_companies(id),

      FOREIGN KEY (company_id, default_account_id)
        REFERENCES business_accounts(company_id, id)
    );

    CREATE TABLE IF NOT EXISTS business_accounting_settings (
      company_id INTEGER PRIMARY KEY,

      receivable_account_id INTEGER NOT NULL,
      sales_income_account_id INTEGER NOT NULL,
      tax_payable_account_id INTEGER NOT NULL,
      sales_journal_id INTEGER NOT NULL,

      lock_date TEXT,

      FOREIGN KEY (company_id)
        REFERENCES business_companies(id),

      FOREIGN KEY (company_id, receivable_account_id)
        REFERENCES business_accounts(company_id, id),

      FOREIGN KEY (company_id, sales_income_account_id)
        REFERENCES business_accounts(company_id, id),

      FOREIGN KEY (company_id, tax_payable_account_id)
        REFERENCES business_accounts(company_id, id),

      FOREIGN KEY (company_id, sales_journal_id)
        REFERENCES business_journals(company_id, id)
    );

    CREATE TABLE IF NOT EXISTS business_journal_entries (
      id INTEGER PRIMARY KEY,
      company_id INTEGER NOT NULL,
      journal_id INTEGER NOT NULL,

      entry_number TEXT NOT NULL,
      entry_date TEXT NOT NULL,

      source_type TEXT NOT NULL
        CHECK (
          source_type IN (
            'invoice',
            'credit_note',
            'payment',
            'manual',
            'bank'
          )
        ),

      source_id INTEGER,
      reference TEXT,
      description TEXT,

      currency TEXT NOT NULL DEFAULT 'MVR'
        CHECK (currency IN ('MVR', 'USD')),

      status TEXT NOT NULL DEFAULT 'draft'
        CHECK (status IN ('draft', 'posted')),

      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      posted_at TEXT,

      UNIQUE (company_id, id),
      UNIQUE (company_id, entry_number),

      FOREIGN KEY (company_id)
        REFERENCES business_companies(id),

      FOREIGN KEY (company_id, journal_id)
        REFERENCES business_journals(company_id, id)
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_entry_source
      ON business_journal_entries(
        company_id,
        source_type,
        source_id
      )
      WHERE source_id IS NOT NULL;

    CREATE TABLE IF NOT EXISTS business_journal_lines (
      id INTEGER PRIMARY KEY,

      company_id INTEGER NOT NULL,
      entry_id INTEGER NOT NULL,
      account_id INTEGER NOT NULL,

      customer_id INTEGER,

      description TEXT,

      debit_minor INTEGER NOT NULL DEFAULT 0
        CHECK (debit_minor >= 0),

      credit_minor INTEGER NOT NULL DEFAULT 0
        CHECK (credit_minor >= 0),

      currency TEXT NOT NULL DEFAULT 'MVR'
        CHECK (currency IN ('MVR', 'USD')),

      amount_currency_minor INTEGER NOT NULL DEFAULT 0,

      maturity_date TEXT,

      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

      CHECK (
        (debit_minor > 0 AND credit_minor = 0)
        OR
        (credit_minor > 0 AND debit_minor = 0)
      ),

      FOREIGN KEY (company_id, entry_id)
        REFERENCES business_journal_entries(company_id, id),

      FOREIGN KEY (company_id, account_id)
        REFERENCES business_accounts(company_id, id),

      FOREIGN KEY (company_id, customer_id)
        REFERENCES business_customers(company_id, id)
    );

    CREATE TABLE IF NOT EXISTS business_journal_sequences (
      company_id INTEGER NOT NULL,
      journal_id INTEGER NOT NULL,

      document_type TEXT NOT NULL,
      sequence_year INTEGER NOT NULL,

      last_number INTEGER NOT NULL DEFAULT 0
        CHECK (last_number >= 0),

      PRIMARY KEY (
        company_id,
        journal_id,
        document_type,
        sequence_year
      ),

      FOREIGN KEY (company_id, journal_id)
        REFERENCES business_journals(company_id, id)
    );

    CREATE INDEX IF NOT EXISTS idx_journal_entries_date
      ON business_journal_entries(
        company_id,
        entry_date
      );

    CREATE INDEX IF NOT EXISTS idx_journal_lines_account
      ON business_journal_lines(
        company_id,
        account_id
      );

    CREATE INDEX IF NOT EXISTS idx_journal_lines_customer
      ON business_journal_lines(
        company_id,
        customer_id
      );

      CREATE TRIGGER IF NOT EXISTS prevent_posted_entry_insert
BEFORE INSERT ON business_journal_entries
WHEN NEW.status = 'posted'
BEGIN
  SELECT RAISE(ABORT, 'Create a draft journal entry first');
END;

CREATE TRIGGER IF NOT EXISTS validate_entry_before_posting
BEFORE UPDATE OF status ON business_journal_entries
WHEN NEW.status = 'posted' AND OLD.status = 'draft'
BEGIN
  SELECT CASE
    WHEN (
      SELECT COUNT(*)
      FROM business_journal_lines
      WHERE company_id = NEW.company_id
      AND entry_id = NEW.id
    ) < 2
    THEN RAISE(ABORT, 'Journal entry requires at least two lines')
  END;

  SELECT CASE
    WHEN (
      SELECT COALESCE(SUM(debit_minor), 0)
             - COALESCE(SUM(credit_minor), 0)
      FROM business_journal_lines
      WHERE company_id = NEW.company_id
      AND entry_id = NEW.id
    ) <> 0
    THEN RAISE(ABORT, 'Journal entry is not balanced')
  END;
END;

CREATE TRIGGER IF NOT EXISTS protect_posted_entry_update
BEFORE UPDATE ON business_journal_entries
WHEN OLD.status = 'posted'
BEGIN
  SELECT RAISE(ABORT, 'Posted journal entries cannot be edited');
END;

CREATE TRIGGER IF NOT EXISTS protect_posted_entry_delete
BEFORE DELETE ON business_journal_entries
WHEN OLD.status = 'posted'
BEGIN
  SELECT RAISE(ABORT, 'Posted journal entries cannot be deleted');
END;

CREATE TRIGGER IF NOT EXISTS protect_posted_line_insert
BEFORE INSERT ON business_journal_lines
WHEN EXISTS (
  SELECT 1
  FROM business_journal_entries
  WHERE company_id = NEW.company_id
  AND id = NEW.entry_id
  AND status = 'posted'
)
BEGIN
  SELECT RAISE(ABORT, 'Cannot add lines to a posted entry');
END;

CREATE TRIGGER IF NOT EXISTS protect_posted_line_update
BEFORE UPDATE ON business_journal_lines
WHEN EXISTS (
  SELECT 1
  FROM business_journal_entries
  WHERE status = 'posted'
  AND (
    (company_id = OLD.company_id AND id = OLD.entry_id)
    OR
    (company_id = NEW.company_id AND id = NEW.entry_id)
  )
)
BEGIN
  SELECT RAISE(ABORT, 'Posted journal lines cannot be edited');
END;

CREATE TRIGGER IF NOT EXISTS protect_posted_line_delete
BEFORE DELETE ON business_journal_lines
WHEN EXISTS (
  SELECT 1
  FROM business_journal_entries
  WHERE company_id = OLD.company_id
  AND id = OLD.entry_id
  AND status = 'posted'
)
BEGIN
  SELECT RAISE(ABORT, 'Posted journal lines cannot be deleted');
END;
  `);
}

module.exports = {
  initializeAccountingSchema,
};
