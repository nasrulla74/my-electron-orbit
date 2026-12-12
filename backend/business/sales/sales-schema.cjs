function initializeSalesSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS business_sales_orders (
      id INTEGER PRIMARY KEY,

      company_id INTEGER NOT NULL,
      customer_id INTEGER NOT NULL,

      quotation_number TEXT NOT NULL,
      order_number TEXT,

      customer_name TEXT NOT NULL,
      customer_tin TEXT,
      billing_address TEXT,

      order_date TEXT NOT NULL,
      validity_date TEXT,

      currency TEXT NOT NULL DEFAULT 'MVR'
        CHECK (currency IN ('MVR', 'USD')),

      customer_reference TEXT,

      payment_terms_days INTEGER NOT NULL DEFAULT 0
        CHECK (payment_terms_days >= 0),

      status TEXT NOT NULL DEFAULT 'draft'
        CHECK (
          status IN (
            'draft',
            'sent',
            'confirmed',
            'cancelled'
          )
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

      confirmed_at TEXT,
      cancelled_at TEXT,

      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

      UNIQUE (company_id, id),
      UNIQUE (company_id, quotation_number),
      UNIQUE (company_id, order_number),

      CHECK (discount_minor <= subtotal_minor),

      CHECK (
        untaxed_minor = subtotal_minor - discount_minor
      ),

      CHECK (
        total_minor = untaxed_minor + tax_minor
      ),

      FOREIGN KEY (company_id, customer_id)
        REFERENCES business_customers(company_id, id)
    );

    CREATE TABLE IF NOT EXISTS business_sales_order_lines (
      id INTEGER PRIMARY KEY,

      company_id INTEGER NOT NULL,
      order_id INTEGER NOT NULL,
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
        CHECK (
          discount_bps >= 0
          AND discount_bps <= 10000
        ),

      tax_bps INTEGER NOT NULL DEFAULT 0
        CHECK (
          tax_bps >= 0
          AND tax_bps <= 10000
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

      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

      UNIQUE (company_id, order_id, position),

      CHECK (discount_minor <= subtotal_minor),

      CHECK (
        untaxed_minor = subtotal_minor - discount_minor
      ),

      CHECK (
        total_minor = untaxed_minor + tax_minor
      ),

      FOREIGN KEY (company_id, order_id)
        REFERENCES business_sales_orders(company_id, id),

      FOREIGN KEY (company_id, service_id)
        REFERENCES business_services(company_id, id)
    );

    CREATE INDEX IF NOT EXISTS idx_sales_orders_customer
      ON business_sales_orders(company_id, customer_id);

    CREATE INDEX IF NOT EXISTS idx_sales_orders_status
      ON business_sales_orders(company_id, status);

    CREATE INDEX IF NOT EXISTS idx_sales_orders_date
      ON business_sales_orders(company_id, order_date);

    CREATE INDEX IF NOT EXISTS idx_sales_order_lines
      ON business_sales_order_lines(company_id, order_id);
  `);
}

module.exports = {
  initializeSalesSchema,
};
