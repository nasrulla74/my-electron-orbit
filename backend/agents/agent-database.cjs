const { initializeKnowledgeDatabase } = require('../tax/maldives/knowledge/knowledge-database.cjs');

function initializeAgentDatabase(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS agents (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      system_prompt TEXT NOT NULL DEFAULT '',
      jurisdiction TEXT NOT NULL DEFAULT '',
      version TEXT NOT NULL DEFAULT '1.0.0',
      is_builtin INTEGER NOT NULL DEFAULT 0
        CHECK (is_builtin IN (0, 1)),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS agent_configs (
      id TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id),
      agent_id TEXT NOT NULL REFERENCES agents(id),

      provider TEXT NOT NULL DEFAULT '',
      model TEXT NOT NULL DEFAULT '',
      custom_instructions TEXT NOT NULL DEFAULT '',

      enabled INTEGER NOT NULL DEFAULT 0
        CHECK (enabled IN (0, 1)),

      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

      UNIQUE (user_id, agent_id)
    );

    CREATE TABLE IF NOT EXISTS agent_companies (
      id TEXT PRIMARY KEY,
      config_id TEXT NOT NULL REFERENCES agent_configs(id)
        ON DELETE CASCADE,
      connection_id TEXT NOT NULL REFERENCES invoice_connections(id),

      company_id INTEGER NOT NULL CHECK (company_id > 0),
      company_name TEXT NOT NULL DEFAULT '',

      enabled INTEGER NOT NULL DEFAULT 0
        CHECK (enabled IN (0, 1)),

      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

      UNIQUE (config_id, connection_id, company_id)
    );

    CREATE TABLE IF NOT EXISTS agent_permissions (
      id TEXT PRIMARY KEY,
      config_id TEXT NOT NULL REFERENCES agent_configs(id)
        ON DELETE CASCADE,

      tool_name TEXT NOT NULL,

      allowed INTEGER NOT NULL DEFAULT 0
        CHECK (allowed IN (0, 1)),

      approval_required INTEGER NOT NULL DEFAULT 1
        CHECK (approval_required IN (0, 1)),

      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

      UNIQUE (config_id, tool_name)
    );

    CREATE TABLE IF NOT EXISTS agent_knowledge_sources (
      id TEXT PRIMARY KEY,
      agent_id TEXT NOT NULL REFERENCES agents(id),

      name TEXT NOT NULL,
      source_url TEXT NOT NULL,
      source_type TEXT NOT NULL DEFAULT 'website',
      status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'verified', 'failed', 'archived')),

      last_checked_at TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

      UNIQUE (agent_id, source_url)
    );

    CREATE TABLE IF NOT EXISTS agent_activity (
      id TEXT PRIMARY KEY,
      config_id TEXT NOT NULL REFERENCES agent_configs(id),

      event_type TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'completed',
      metadata_json TEXT NOT NULL DEFAULT '{}',

      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_agent_configs_user
      ON agent_configs(user_id);

    CREATE INDEX IF NOT EXISTS idx_agent_companies_config
      ON agent_companies(config_id);

    CREATE INDEX IF NOT EXISTS idx_agent_permissions_config
      ON agent_permissions(config_id);

    CREATE INDEX IF NOT EXISTS idx_agent_knowledge_agent
      ON agent_knowledge_sources(agent_id);

    CREATE INDEX IF NOT EXISTS idx_agent_activity_config
      ON agent_activity(config_id, created_at);
  `);
  const companyColumns = db.prepare('PRAGMA table_info(agent_companies)').all();

  if (!companyColumns.some((column) => column.name === 'connection_revision')) {
    db.exec(`
    ALTER TABLE agent_companies
    ADD COLUMN connection_revision TEXT NOT NULL DEFAULT '';
  `);
  }
  initializeKnowledgeDatabase(db);
}

module.exports = {
  initializeAgentDatabase,
};
