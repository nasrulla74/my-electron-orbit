const { DatabaseSync } = require('node:sqlite');
const { randomUUID } = require('node:crypto');
const path = require('node:path');

const { initializeAgentDatabase } = require('./agent-database.cjs');
const { registerBuiltinAgents } = require('./agent-registry.cjs');
const { listAgentTools } = require('./agent-permissions.cjs');
const { createAgentCompanies } = require('./agent-companies.cjs');
const { createMiraSync } = require('../tax/maldives/knowledge/mira-sync.cjs');
const { createKnowledgeImport } = require('../tax/maldives/knowledge/knowledge-import.cjs');
const { createKnowledgeExtraction } = require('../tax/maldives/knowledge/knowledge-extraction.cjs');
const { createKnowledgeSearch } = require('../tax/maldives/knowledge/knowledge-search.cjs');
const { createKnowledgeReview } = require('../tax/maldives/knowledge/knowledge-review.cjs');

function registerAgents({ app, ipcMain, auth, isTrustedRequest, invoices, dialog }) {
  const db = new DatabaseSync(path.join(app.getPath('userData'), 'orbit.sqlite'));

  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
  `);

  initializeAgentDatabase(db);
  registerBuiltinAgents(db);

  let closed = false;

  function current(userId) {
    if (closed || auth.current()?.id !== userId) {
      throw new Error('Sign in again to continue.');
    }
  }

  function getAgent(agentId) {
    const agent = db
      .prepare(
        `
      SELECT *
      FROM agents
      WHERE id = ? AND is_builtin = 1
    `,
      )
      .get(agentId);

    if (!agent) {
      throw new Error('Agent not found.');
    }

    return agent;
  }

  function ensureConfig(userId, agentId) {
    current(userId);
    getAgent(agentId);

    db.prepare(
      `
      INSERT INTO agent_configs (
        id,
        user_id,
        agent_id
      )
      VALUES (?, ?, ?)
      ON CONFLICT(user_id, agent_id) DO NOTHING
    `,
    ).run(randomUUID(), userId, agentId);

    return db
      .prepare(
        `
      SELECT *
      FROM agent_configs
      WHERE user_id = ?
        AND agent_id = ?
    `,
      )
      .get(userId, agentId);
  }

  function listAgents(userId) {
    current(userId);

    return db
      .prepare(
        `
      SELECT
        a.id,
        a.name,
        a.description,
        a.jurisdiction,
        a.version,
        a.is_builtin,
        COALESCE(c.provider, '') AS provider,
        COALESCE(c.model, '') AS model,
        COALESCE(c.enabled, 0) AS enabled
      FROM agents a
      LEFT JOIN agent_configs c
        ON c.agent_id = a.id
        AND c.user_id = ?
      WHERE a.is_builtin = 1
      ORDER BY a.name
    `,
      )
      .all(userId);
  }

  function getDetails(userId, input) {
    current(userId);

    const agent = getAgent(input.agent_id);

    const config = ensureConfig(userId, agent.id);

    const knowledgeSources = db
      .prepare(
        `
      SELECT *
      FROM agent_knowledge_sources
      WHERE agent_id = ?
      ORDER BY name
    `,
      )
      .all(agent.id);

    return {
      agent,
      config,
      knowledgeSources,
      tools: listAgentTools(),
    };
  }

  function listActivity(userId, input) {
    current(userId);

    const config = ensureConfig(userId, input.agent_id);

    return db
      .prepare(
        `
      SELECT *
      FROM agent_activity
      WHERE config_id = ?
      ORDER BY created_at DESC, id DESC
      LIMIT 100
    `,
      )
      .all(config.id);
  }
  function saveConfig(userId, input) {
    current(userId);

    const config = ensureConfig(userId, input.agent_id);

    const provider = String(input.provider || '').trim();
    const model = String(input.model || '').trim();

    const customInstructions = String(input.custom_instructions || '').trim();

    if (!provider || !model) {
      throw new Error('Select an AI provider and model.');
    }

    if (typeof input.enabled !== 'boolean') {
      throw new Error('Invalid agent status.');
    }

    if (customInstructions.length > 10000) {
      throw new Error('Custom instructions must not exceed 10,000 characters.');
    }

    // Validate the user's existing AI connection.

    const connection = db
      .prepare(
        `
    SELECT models_json
    FROM ai_connections
    WHERE user_id = ?
      AND provider = ?
  `,
      )
      .get(userId, provider);

    if (!connection) {
      throw new Error('AI provider is not configured.');
    }

    const models = JSON.parse(connection.models_json);

    if (!models.some((item) => item.id === model)) {
      throw new Error('Select an available model from the configured provider.');
    }

    const enabled = input.enabled ? 1 : 0;
    const now = new Date().toISOString();

    db.exec('BEGIN IMMEDIATE');

    try {
      db.prepare(
        `
      UPDATE agent_configs
      SET
        provider = ?,
        model = ?,
        custom_instructions = ?,
        enabled = ?,
        updated_at = ?
      WHERE id = ?
        AND user_id = ?
    `,
      ).run(provider, model, customInstructions, enabled, now, config.id, userId);

      db.prepare(
        `
      INSERT INTO agent_activity (
        id,
        config_id,
        event_type,
        description,
        status,
        metadata_json,
        created_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `,
      ).run(
        randomUUID(),
        config.id,
        'configuration_updated',
        'Agent configuration updated.',
        'completed',
        JSON.stringify({
          provider,
          model,
          enabled: Boolean(enabled),
        }),
        now,
      );

      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }

    return ensureConfig(userId, input.agent_id);
  }

  const companies = createAgentCompanies({
    db,
    current,
    ensureConfig,
    invoices,
  });

  const miraSync = createMiraSync({
    db,
    current,
  });

  const knowledgeImport = createKnowledgeImport({
    db,
    current,
    dialog,
  });

  const knowledgeExtraction = createKnowledgeExtraction({
    db,
    current,
  });

  const knowledgeSearch = createKnowledgeSearch({
    db,
    current,
  });

  const knowledgeReview = createKnowledgeReview({
    db,
    current,
  });

  const actions = {
    list: listAgents,
    get: getDetails,
    activity: listActivity,
    saveConfig,
    listCompanies: companies.listCompanies,
    assignCompany: companies.assignCompany,
    revokeCompany: companies.revokeCompany,
    listKnowledgeSources: miraSync.listSources,
    syncKnowledgeSource: miraSync.syncSource,
    listKnowledgeSyncRuns: miraSync.listSyncRuns,
    importKnowledgePdf: knowledgeImport.importPdf,
    listKnowledgeVersions: knowledgeExtraction.listVersions,
    extractKnowledgeVersion: knowledgeExtraction.extractVersion,
    getKnowledgePage: knowledgeSearch.getDocumentPage,
    searchKnowledge: knowledgeSearch.searchKnowledge,
    reviewKnowledgeVersion: knowledgeReview.reviewVersion,
    listKnowledgeReviews: knowledgeReview.listReviews,
    updateKnowledgeEffectivePeriod: knowledgeReview.updateEffectivePeriod,
    supersedeKnowledgeVersion: knowledgeReview.supersedeVersion,
  };

  for (const [name, action] of Object.entries(actions)) {
    ipcMain.handle(`agents:${name}`, async (event, input = {}) => {
      if (!isTrustedRequest(event)) {
        return { error: 'Untrusted request.' };
      }

      try {
        const user = auth.current();

        if (!user) {
          throw new Error('Sign in to manage agents.');
        }

        return {
          data: await action(user.id, input),
        };
      } catch (error) {
        return {
          error: error.message || 'Agent request failed.',
        };
      }
    });
  }

  return {
    close() {
      if (closed) return;

      closed = true;

      for (const name of Object.keys(actions)) {
        ipcMain.removeHandler(`agents:${name}`);
      }

      db.close();
    },
  };
}

module.exports = {
  registerAgents,
};
