function initializeAddressSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS business_customer_addresses (
      id INTEGER PRIMARY KEY,
      company_id INTEGER NOT NULL,
      customer_id INTEGER NOT NULL,

      address_type TEXT NOT NULL DEFAULT 'registered'
        CHECK (
          address_type IN (
            'registered',
            'billing',
            'delivery',
            'branch',
            'other'
          )
        ),

      label TEXT NOT NULL,
      address_line_1 TEXT NOT NULL,
      address_line_2 TEXT,
      island TEXT,
      atoll TEXT,
      postal_code TEXT,
      country TEXT NOT NULL DEFAULT 'Maldives',

      is_default INTEGER NOT NULL DEFAULT 0
        CHECK (is_default IN (0, 1)),

      notes TEXT,

      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

      FOREIGN KEY (company_id, customer_id)
        REFERENCES business_customers(company_id, id)
    );

    CREATE INDEX IF NOT EXISTS idx_customer_addresses
      ON business_customer_addresses(
        company_id,
        customer_id
      );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_customer_default_address
      ON business_customer_addresses(
        company_id,
        customer_id,
        address_type
      )
      WHERE is_default = 1;
  `);
}

module.exports = {
  initializeAddressSchema,
};
