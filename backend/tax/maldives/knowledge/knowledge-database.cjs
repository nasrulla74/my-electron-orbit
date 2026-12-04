function initializeKnowledgeDatabase(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS tax_knowledge_documents (
      id TEXT PRIMARY KEY,

      source_id TEXT NOT NULL
        REFERENCES agent_knowledge_sources(id),

      document_key TEXT NOT NULL,
      title TEXT NOT NULL,
      document_type TEXT NOT NULL,
      reference_number TEXT NOT NULL DEFAULT '',
      language TEXT NOT NULL DEFAULT 'en',

      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

      UNIQUE (source_id, document_key, language)
    );

    CREATE TABLE IF NOT EXISTS tax_knowledge_versions (
      id TEXT PRIMARY KEY,

      document_id TEXT NOT NULL
        REFERENCES tax_knowledge_documents(id),

      version_label TEXT NOT NULL DEFAULT '',
      source_url TEXT NOT NULL,

      published_date TEXT,
      consolidated_date TEXT,
      effective_from TEXT,
      effective_to TEXT,

      content_hash TEXT NOT NULL,
      content_type TEXT NOT NULL DEFAULT '',
      original_content BLOB,
      extracted_text TEXT NOT NULL DEFAULT '',

      review_status TEXT NOT NULL DEFAULT 'pending'
        CHECK (
          review_status IN (
            'pending',
            'verified',
            'rejected',
            'superseded'
          )
        ),

      retrieved_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

      verified_at TEXT,

      verified_by INTEGER
        REFERENCES users(id),

      CHECK (
        effective_to IS NULL
        OR effective_from IS NULL
        OR effective_to >= effective_from
      ),

      UNIQUE (document_id, content_hash)
    );

    CREATE TABLE IF NOT EXISTS tax_knowledge_sections (
      id TEXT PRIMARY KEY,

      version_id TEXT NOT NULL
        REFERENCES tax_knowledge_versions(id),

      section_reference TEXT NOT NULL DEFAULT '',
      heading TEXT NOT NULL DEFAULT '',
      content TEXT NOT NULL,

      page_from INTEGER,
      page_to INTEGER,

      sort_order INTEGER NOT NULL DEFAULT 0,

      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS tax_knowledge_reviews (
      id TEXT PRIMARY KEY,

      version_id TEXT NOT NULL
        REFERENCES tax_knowledge_versions(id),

      user_id INTEGER NOT NULL
        REFERENCES users(id),

      decision TEXT NOT NULL
        CHECK (
          decision IN (
            'verified',
            'rejected',
            'superseded'
          )
        ),

      notes TEXT NOT NULL DEFAULT '',

      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS tax_knowledge_sync_runs (
      id TEXT PRIMARY KEY,

      source_id TEXT NOT NULL
        REFERENCES agent_knowledge_sources(id),

      status TEXT NOT NULL DEFAULT 'pending'
        CHECK (
          status IN (
            'pending',
            'running',
            'completed',
            'unchanged',
            'failed'
          )
        ),

      documents_found INTEGER NOT NULL DEFAULT 0,
      versions_added INTEGER NOT NULL DEFAULT 0,

      error_message TEXT NOT NULL DEFAULT '',

      started_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      completed_at TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_tax_documents_source
      ON tax_knowledge_documents(source_id);

    CREATE INDEX IF NOT EXISTS idx_tax_versions_document
      ON tax_knowledge_versions(document_id);

    CREATE INDEX IF NOT EXISTS idx_tax_versions_review
      ON tax_knowledge_versions(review_status);

    CREATE INDEX IF NOT EXISTS idx_tax_versions_effective
      ON tax_knowledge_versions(
        effective_from,
        effective_to
      );

    CREATE INDEX IF NOT EXISTS idx_tax_sections_version
      ON tax_knowledge_sections(
        version_id,
        sort_order
      );

    CREATE INDEX IF NOT EXISTS idx_tax_reviews_version
      ON tax_knowledge_reviews(version_id);

    CREATE INDEX IF NOT EXISTS idx_tax_sync_source
      ON tax_knowledge_sync_runs(
        source_id,
        started_at
      );
  `);
  const columns = db
    .prepare(
      `
  PRAGMA table_info(tax_knowledge_versions)
`,
    )
    .all();

  if (!columns.some((column) => column.name === 'acquisition_method')) {
    db.exec(`
    ALTER TABLE tax_knowledge_versions
    ADD COLUMN acquisition_method TEXT
    NOT NULL DEFAULT 'online';
  `);
  }

  if (!columns.some((column) => column.name === 'original_filename')) {
    db.exec(`
    ALTER TABLE tax_knowledge_versions
    ADD COLUMN original_filename TEXT
    NOT NULL DEFAULT '';
  `);
  }
  const extractionColumns = db
    .prepare(
      `
  PRAGMA table_info(tax_knowledge_versions)
`,
    )
    .all();

  const migrations = [
    {
      name: 'extraction_status',
      sql: `
      ALTER TABLE tax_knowledge_versions
      ADD COLUMN extraction_status TEXT
      NOT NULL DEFAULT 'pending';
    `,
    },
    {
      name: 'page_count',
      sql: `
      ALTER TABLE tax_knowledge_versions
      ADD COLUMN page_count INTEGER
      NOT NULL DEFAULT 0;
    `,
    },
    {
      name: 'extracted_at',
      sql: `
      ALTER TABLE tax_knowledge_versions
      ADD COLUMN extracted_at TEXT;
    `,
    },
    {
      name: 'extraction_error',
      sql: `
      ALTER TABLE tax_knowledge_versions
      ADD COLUMN extraction_error TEXT
      NOT NULL DEFAULT '';
    `,
    },
  ];

  for (const migration of migrations) {
    if (!extractionColumns.some((column) => column.name === migration.name)) {
      db.exec(migration.sql);
    }
  }

  const effectiveDateColumns = db
    .prepare(
      `
  PRAGMA table_info(tax_knowledge_versions)
`,
    )
    .all();

  if (!effectiveDateColumns.some((column) => column.name === 'effective_to_open')) {
    db.exec(`
    ALTER TABLE tax_knowledge_versions
    ADD COLUMN effective_to_open INTEGER
    NOT NULL DEFAULT 0
    CHECK (effective_to_open IN (0, 1));
  `);
  }

  const lifecycleColumns = db
    .prepare(
      `
  PRAGMA table_info(tax_knowledge_versions)
`,
    )
    .all();

  const lifecycleMigrations = [
    {
      name: 'superseded_by_version_id',
      sql: `
      ALTER TABLE tax_knowledge_versions
      ADD COLUMN superseded_by_version_id TEXT
      REFERENCES tax_knowledge_versions(id);
    `,
    },
    {
      name: 'superseded_at',
      sql: `
      ALTER TABLE tax_knowledge_versions
      ADD COLUMN superseded_at TEXT;
    `,
    },
  ];

  for (const migration of lifecycleMigrations) {
    if (!lifecycleColumns.some((column) => column.name === migration.name)) {
      db.exec(migration.sql);
    }
  }
}

module.exports = {
  initializeKnowledgeDatabase,
};
