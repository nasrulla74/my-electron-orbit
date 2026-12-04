function initializeServiceSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS business_service_categories (
      id INTEGER PRIMARY KEY,
      company_id INTEGER NOT NULL,

      name TEXT NOT NULL,
      description TEXT,

      status TEXT NOT NULL DEFAULT 'active'
        CHECK (status IN ('active', 'archived')),

      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

      UNIQUE (company_id, name),
      UNIQUE (company_id, id),

      FOREIGN KEY (company_id)
        REFERENCES business_companies(id)
    );

    CREATE TABLE IF NOT EXISTS business_services (
      id INTEGER PRIMARY KEY,
      company_id INTEGER NOT NULL,
      category_id INTEGER,

      code TEXT NOT NULL,
      name TEXT NOT NULL,
      description TEXT,

      item_type TEXT NOT NULL DEFAULT 'service'
        CHECK (
          item_type IN ('service', 'product')
        ),

      unit_of_measure TEXT NOT NULL DEFAULT 'Unit',

      billing_type TEXT NOT NULL DEFAULT 'one_time'
        CHECK (
          billing_type IN (
            'one_time',
            'recurring'
          )
        ),

      billing_interval TEXT NOT NULL DEFAULT 'none'
        CHECK (
          billing_interval IN (
            'none',
            'monthly',
            'quarterly',
            'semiannual',
            'annual'
          )
        ),

      sale_enabled INTEGER NOT NULL DEFAULT 1
        CHECK (sale_enabled IN (0, 1)),

      status TEXT NOT NULL DEFAULT 'active'
        CHECK (
          status IN ('active', 'archived')
        ),

      notes TEXT,

      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

      UNIQUE (company_id, code),
      UNIQUE (company_id, id),

      CHECK (
        (billing_type = 'one_time'
          AND billing_interval = 'none')
        OR
        (billing_type = 'recurring'
          AND billing_interval <> 'none')
      ),

      FOREIGN KEY (company_id)
        REFERENCES business_companies(id),

      FOREIGN KEY (company_id, category_id)
        REFERENCES business_service_categories(company_id, id)
    );

    CREATE TABLE IF NOT EXISTS business_service_prices (
      id INTEGER PRIMARY KEY,
      company_id INTEGER NOT NULL,
      service_id INTEGER NOT NULL,

      currency TEXT NOT NULL DEFAULT 'MVR'
        CHECK (currency IN ('MVR', 'USD')),

      sale_price_minor INTEGER NOT NULL DEFAULT 0
        CHECK (sale_price_minor >= 0),

      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

      UNIQUE (
        company_id,
        service_id,
        currency
      ),

      FOREIGN KEY (company_id, service_id)
        REFERENCES business_services(company_id, id)
    );

    CREATE INDEX IF NOT EXISTS idx_business_services_name
      ON business_services(company_id, name);

    CREATE INDEX IF NOT EXISTS idx_business_services_status
      ON business_services(company_id, status);

    CREATE INDEX IF NOT EXISTS idx_business_services_category
      ON business_services(company_id, category_id);
  `);
}

module.exports = {
  initializeServiceSchema,
};
