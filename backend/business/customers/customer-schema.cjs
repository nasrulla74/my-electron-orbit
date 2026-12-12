function initializeCustomerSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS business_customers (
      id INTEGER PRIMARY KEY,
      company_id INTEGER NOT NULL,
      customer_number TEXT NOT NULL,

      customer_type TEXT NOT NULL DEFAULT 'company'
        CHECK (customer_type IN ('company', 'individual')),

      name TEXT NOT NULL,
      legal_name TEXT,
      registration_number TEXT,
      tin TEXT,
      identity_number TEXT,

      email TEXT,
      phone TEXT,
      mobile TEXT,
      website TEXT,

      address_line_1 TEXT,
      address_line_2 TEXT,
      island TEXT,
      atoll TEXT,
      country TEXT NOT NULL DEFAULT 'Maldives',
      postal_code TEXT,

      currency TEXT NOT NULL DEFAULT 'MVR',

      payment_terms_days INTEGER NOT NULL DEFAULT 0
        CHECK (payment_terms_days >= 0),

      credit_limit_minor INTEGER NOT NULL DEFAULT 0
        CHECK (credit_limit_minor >= 0),

      status TEXT NOT NULL DEFAULT 'active'
        CHECK (status IN ('active', 'inactive', 'archived')),

      notes TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

      UNIQUE (company_id, customer_number),
      UNIQUE (company_id, id),

      FOREIGN KEY (company_id)
        REFERENCES business_companies(id)
    );

    CREATE INDEX IF NOT EXISTS idx_business_customers_name
      ON business_customers(company_id, name);

    CREATE INDEX IF NOT EXISTS idx_business_customers_status
      ON business_customers(company_id, status);

    CREATE TABLE IF NOT EXISTS business_customer_contacts (
      id INTEGER PRIMARY KEY,
      company_id INTEGER NOT NULL,
      customer_id INTEGER NOT NULL,

      name TEXT NOT NULL,
      designation TEXT,
      department TEXT,
      email TEXT,
      phone TEXT,
      mobile TEXT,

      is_primary INTEGER NOT NULL DEFAULT 0
        CHECK (is_primary IN (0, 1)),

      notes TEXT,

      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

      FOREIGN KEY (company_id, customer_id)
        REFERENCES business_customers(company_id, id)
    );

    CREATE INDEX IF NOT EXISTS idx_business_customer_contacts
      ON business_customer_contacts(company_id, customer_id);

    CREATE UNIQUE INDEX IF NOT EXISTS idx_customer_primary_contact
      ON business_customer_contacts(company_id, customer_id)
      WHERE is_primary = 1;
  `);
}

module.exports = {
  initializeCustomerSchema,
};
