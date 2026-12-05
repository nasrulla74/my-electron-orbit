function initializeInvoiceAccountingSchema(db) {
  const columns = db
    .prepare(
      `
    PRAGMA table_info(business_invoices)
  `,
    )
    .all();

  const names = new Set(columns.map((column) => column.name));

  if (!names.has('journal_id')) {
    db.exec(`
      ALTER TABLE business_invoices
      ADD COLUMN journal_id INTEGER
      REFERENCES business_journals(id);
    `);
  }

  if (!names.has('journal_entry_id')) {
    db.exec(`
      ALTER TABLE business_invoices
      ADD COLUMN journal_entry_id INTEGER
      REFERENCES business_journal_entries(id);
    `);
  }

  db.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_invoice_journal_entry
      ON business_invoices(
        company_id,
        journal_entry_id
      )
      WHERE journal_entry_id IS NOT NULL;

    CREATE INDEX IF NOT EXISTS idx_invoice_journal
      ON business_invoices(company_id, journal_id);

    CREATE TRIGGER IF NOT EXISTS protect_posted_invoice_update
    BEFORE UPDATE ON business_invoices
    WHEN OLD.status = 'posted'
    BEGIN
      SELECT RAISE(
        ABORT,
        'Posted invoices cannot be edited'
      );
    END;

    CREATE TRIGGER IF NOT EXISTS protect_posted_invoice_delete
    BEFORE DELETE ON business_invoices
    WHEN OLD.status = 'posted'
    BEGIN
      SELECT RAISE(
        ABORT,
        'Posted invoices cannot be deleted'
      );
    END;

    CREATE TRIGGER IF NOT EXISTS protect_posted_invoice_line_insert
    BEFORE INSERT ON business_invoice_lines
    WHEN EXISTS (
      SELECT 1
      FROM business_invoices
      WHERE company_id = NEW.company_id
      AND id = NEW.invoice_id
      AND status = 'posted'
    )
    BEGIN
      SELECT RAISE(
        ABORT,
        'Cannot add lines to a posted invoice'
      );
    END;

    CREATE TRIGGER IF NOT EXISTS protect_posted_invoice_line_update
    BEFORE UPDATE ON business_invoice_lines
    WHEN EXISTS (
      SELECT 1
      FROM business_invoices
      WHERE status = 'posted'
      AND (
        (company_id = OLD.company_id AND id = OLD.invoice_id)
        OR
        (company_id = NEW.company_id AND id = NEW.invoice_id)
      )
    )
    BEGIN
      SELECT RAISE(
        ABORT,
        'Posted invoice lines cannot be edited'
      );
    END;

    CREATE TRIGGER IF NOT EXISTS protect_posted_invoice_line_delete
    BEFORE DELETE ON business_invoice_lines
    WHEN EXISTS (
      SELECT 1
      FROM business_invoices
      WHERE company_id = OLD.company_id
      AND id = OLD.invoice_id
      AND status = 'posted'
    )
    BEGIN
      SELECT RAISE(
        ABORT,
        'Posted invoice lines cannot be deleted'
      );
    END;

    CREATE TRIGGER IF NOT EXISTS validate_invoice_accounting_link
    BEFORE UPDATE OF status ON business_invoices
    WHEN NEW.status = 'posted' AND OLD.status = 'draft'
    BEGIN
      SELECT CASE
        WHEN NEW.journal_id IS NULL
          OR NEW.journal_entry_id IS NULL
        THEN RAISE(
          ABORT,
          'Invoice accounting entry is required'
        )
      END;

      SELECT CASE
        WHEN NOT EXISTS (
          SELECT 1
          FROM business_journal_entries
          WHERE company_id = NEW.company_id
          AND id = NEW.journal_entry_id
          AND journal_id = NEW.journal_id
          AND source_id = NEW.id
          AND source_type = NEW.invoice_type
          AND status = 'posted'
          AND currency = NEW.currency
        )
        THEN RAISE(
          ABORT,
          'Invalid invoice accounting entry'
        )
      END;
    END;
  `);
}

module.exports = {
  initializeInvoiceAccountingSchema,
};
