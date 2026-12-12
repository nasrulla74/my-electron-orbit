function initializeInvoiceSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS business_invoices (
      id INTEGER PRIMARY KEY,

      company_id INTEGER NOT NULL,
      customer_id INTEGER NOT NULL,
      sales_order_id INTEGER,

      invoice_number TEXT,

      invoice_type TEXT NOT NULL DEFAULT 'invoice'
        CHECK (
          invoice_type IN ('invoice', 'credit_note')
        ),

      reversed_invoice_id INTEGER,

      customer_name TEXT NOT NULL,
      customer_tin TEXT,
      billing_address TEXT,

      invoice_date TEXT NOT NULL,
      due_date TEXT NOT NULL,

      currency TEXT NOT NULL DEFAULT 'MVR'
        CHECK (currency IN ('MVR', 'USD')),

      customer_reference TEXT,
      origin_reference TEXT,

      payment_terms_days INTEGER NOT NULL DEFAULT 0
        CHECK (payment_terms_days >= 0),

      status TEXT NOT NULL DEFAULT 'draft'
        CHECK (
          status IN ('draft', 'posted', 'cancelled')
        ),

      subtotal_minor INTEGER NOT NULL DEFAULT 0
        CHECK (subtotal_minor >= 0),

      discount_minor INTEGER NOT NULL DEFAULT 0
        CHECK (discount_minor >= 0),

      untaxed_minor INTEGER NOT NULL DEFAULT 0
        CHECK (untaxed_minor >= 0),

      tax_minor INTEGER NOT NULL DEFAULT 0
        CHECK (tax_minor >= 0),

      total_minor INTEGER NOT NULL DEFAULT 0
        CHECK (total_minor >= 0),

      terms_conditions TEXT,
      notes TEXT,

      posted_at TEXT,
      cancelled_at TEXT,

      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

      UNIQUE (company_id, id),
      UNIQUE (company_id, invoice_number),

      CHECK (due_date >= invoice_date),

      CHECK (discount_minor <= subtotal_minor),

      CHECK (
        untaxed_minor = subtotal_minor - discount_minor
      ),

      CHECK (
        total_minor = untaxed_minor + tax_minor
      ),

      CHECK (
        status <> 'posted'
        OR invoice_number IS NOT NULL
      ),

      CHECK (
        invoice_type <> 'invoice'
        OR reversed_invoice_id IS NULL
      ),

      FOREIGN KEY (company_id, customer_id)
        REFERENCES business_customers(company_id, id),

      FOREIGN KEY (company_id, sales_order_id)
        REFERENCES business_sales_orders(company_id, id),

      FOREIGN KEY (company_id, reversed_invoice_id)
        REFERENCES business_invoices(company_id, id)
    );

    CREATE TABLE IF NOT EXISTS business_invoice_lines (
      id INTEGER PRIMARY KEY,

      company_id INTEGER NOT NULL,
      invoice_id INTEGER NOT NULL,
      service_id INTEGER,

      position INTEGER NOT NULL DEFAULT 1,

      service_code TEXT,
      service_name TEXT NOT NULL,
      description TEXT,

      unit_of_measure TEXT NOT NULL DEFAULT 'Unit',

      quantity_scaled INTEGER NOT NULL DEFAULT 1000
        CHECK (quantity_scaled > 0),

      unit_price_minor INTEGER NOT NULL DEFAULT 0
        CHECK (unit_price_minor >= 0),

      discount_bps INTEGER NOT NULL DEFAULT 0
        CHECK (discount_bps BETWEEN 0 AND 10000),

      tax_bps INTEGER NOT NULL DEFAULT 0
        CHECK (tax_bps BETWEEN 0 AND 10000),

      subtotal_minor INTEGER NOT NULL DEFAULT 0
        CHECK (subtotal_minor >= 0),

      discount_minor INTEGER NOT NULL DEFAULT 0
        CHECK (discount_minor >= 0),

      untaxed_minor INTEGER NOT NULL DEFAULT 0
        CHECK (untaxed_minor >= 0),

      tax_minor INTEGER NOT NULL DEFAULT 0
        CHECK (tax_minor >= 0),

      total_minor INTEGER NOT NULL DEFAULT 0
        CHECK (total_minor >= 0),

      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

      UNIQUE (company_id, invoice_id, position),

      CHECK (discount_minor <= subtotal_minor),

      CHECK (
        untaxed_minor = subtotal_minor - discount_minor
      ),

      CHECK (
        total_minor = untaxed_minor + tax_minor
      ),

      FOREIGN KEY (company_id, invoice_id)
        REFERENCES business_invoices(company_id, id),

      FOREIGN KEY (company_id, service_id)
        REFERENCES business_services(company_id, id)
    );

    CREATE INDEX IF NOT EXISTS idx_business_invoices_customer
      ON business_invoices(company_id, customer_id);

    CREATE INDEX IF NOT EXISTS idx_business_invoices_status
      ON business_invoices(company_id, status);

    CREATE INDEX IF NOT EXISTS idx_business_invoices_date
      ON business_invoices(company_id, invoice_date);

    CREATE INDEX IF NOT EXISTS idx_business_invoices_due
      ON business_invoices(company_id, due_date);

    CREATE INDEX IF NOT EXISTS idx_business_invoices_sales_order
      ON business_invoices(company_id, sales_order_id);

    CREATE INDEX IF NOT EXISTS idx_business_invoice_lines
      ON business_invoice_lines(company_id, invoice_id);

    CREATE UNIQUE INDEX IF NOT EXISTS idx_unique_active_sales_invoice
      ON business_invoices(company_id, sales_order_id)
      WHERE sales_order_id IS NOT NULL
        AND invoice_type = 'invoice'
        AND status <> 'cancelled';
  `);
}

module.exports = {
  initializeInvoiceSchema,
};
