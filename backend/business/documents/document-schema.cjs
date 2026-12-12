function initializeDocumentSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS business_customer_documents (
      id INTEGER PRIMARY KEY,
      company_id INTEGER NOT NULL,
      customer_id INTEGER NOT NULL,

      title TEXT NOT NULL,

      category TEXT NOT NULL DEFAULT 'other'
        CHECK (
          category IN (
            'registration',
            'tax',
            'agreement',
            'identification',
            'licence',
            'banking',
            'other'
          )
        ),

      reference_number TEXT,
      issuing_authority TEXT,
      issue_date TEXT,
      expiry_date TEXT,

      status TEXT NOT NULL DEFAULT 'active'
        CHECK (
          status IN ('active', 'archived')
        ),

      notes TEXT,

      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

      UNIQUE (company_id, customer_id, id),

      CHECK (
        expiry_date IS NULL
        OR issue_date IS NULL
        OR expiry_date >= issue_date
      ),

      FOREIGN KEY (company_id, customer_id)
        REFERENCES business_customers(company_id, id)
    );

    CREATE TABLE IF NOT EXISTS business_document_versions (
      id INTEGER PRIMARY KEY,

      company_id INTEGER NOT NULL,
      customer_id INTEGER NOT NULL,
      document_id INTEGER NOT NULL,

      version_number INTEGER NOT NULL
        CHECK (version_number >= 1),

      original_filename TEXT NOT NULL,
      stored_filename TEXT NOT NULL,
      mime_type TEXT NOT NULL,

      file_size INTEGER NOT NULL
        CHECK (file_size > 0),

      checksum_sha256 TEXT NOT NULL,

      issue_date TEXT,
      expiry_date TEXT,
      notes TEXT,

      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

      UNIQUE (document_id, version_number),
      UNIQUE (stored_filename),

      FOREIGN KEY (
        company_id,
        customer_id,
        document_id
      )
      REFERENCES business_customer_documents(
        company_id,
        customer_id,
        id
      )
    );

    CREATE INDEX IF NOT EXISTS idx_business_documents_customer
      ON business_customer_documents(
        company_id,
        customer_id,
        status
      );

    CREATE INDEX IF NOT EXISTS idx_business_documents_expiry
      ON business_customer_documents(
        company_id,
        expiry_date
      );

    CREATE INDEX IF NOT EXISTS idx_business_document_versions
      ON business_document_versions(
        company_id,
        customer_id,
        document_id,
        version_number
      );
  `);
}

module.exports = {
  initializeDocumentSchema,
};
