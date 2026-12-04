const { randomUUID } = require('node:crypto');

const { getMiraSource, downloadMiraSource } = require('./mira-downloader.cjs');

const { storeKnowledgeDocument } = require('./knowledge-storage.cjs');

function createMiraSync({ db, current, downloader = downloadMiraSource }) {
  const activeSources = new Set();

  async function syncSource(userId, input) {
    current(userId);

    const source = getMiraSource(input.source_id);

    const registered = db
      .prepare(
        `
      SELECT id
      FROM agent_knowledge_sources
      WHERE id = ?
    `,
      )
      .get(source.id);

    if (!registered) {
      throw new Error('Knowledge source is not registered.');
    }

    if (activeSources.has(source.id)) {
      throw new Error('This source is already synchronizing.');
    }

    const runId = randomUUID();

    db.prepare(
      `
      INSERT INTO tax_knowledge_sync_runs (
        id,
        source_id,
        status
      )
      VALUES (?, ?, 'running')
    `,
    ).run(runId, source.id);

    activeSources.add(source.id);

    try {
      const downloaded = await downloader(source.id);

      current(userId);

      const result = storeKnowledgeDocument(db, downloaded);

      const changed = result.status === 'created';

      db.prepare(
        `
        UPDATE tax_knowledge_sync_runs
        SET
          status = ?,
          documents_found = 1,
          versions_added = ?,
          completed_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `,
      ).run(changed ? 'completed' : 'unchanged', changed ? 1 : 0, runId);

      db.prepare(
        `
        UPDATE agent_knowledge_sources
        SET
          last_checked_at = CURRENT_TIMESTAMP,
          updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `,
      ).run(source.id);

      return {
        run_id: runId,
        source_id: source.id,
        document_id: result.document_id,
        version_id: result.version_id,
        status: result.status,
        size_bytes: downloaded.size_bytes,
      };
    } catch (error) {
      const message = String(error.message || 'MIRA synchronization failed.').slice(0, 1000);

      try {
        db.prepare(
          `
          UPDATE tax_knowledge_sync_runs
          SET
            status = 'failed',
            error_message = ?,
            completed_at = CURRENT_TIMESTAMP
          WHERE id = ?
        `,
        ).run(message, runId);
      } catch {
        // The application may be shutting down.
      }

      throw new Error(message);
    } finally {
      activeSources.delete(source.id);
    }
  }

  function listSources(userId) {
    current(userId);

    return db
      .prepare(
        `
      SELECT
        s.id,
        s.name,
        s.source_url,
        s.source_type,
        s.status,
        s.last_checked_at,

        COUNT(DISTINCT d.id) AS document_count,

        COUNT(DISTINCT v.id) AS version_count,

        COUNT(DISTINCT CASE
          WHEN v.review_status = 'verified'
          THEN v.id
        END) AS verified_count,

        COUNT(DISTINCT CASE
          WHEN v.review_status = 'pending'
          THEN v.id
        END) AS pending_count

      FROM agent_knowledge_sources s

      LEFT JOIN tax_knowledge_documents d
        ON d.source_id = s.id

      LEFT JOIN tax_knowledge_versions v
        ON v.document_id = d.id

      WHERE s.agent_id = 'appeul-accountant-odoo'

      GROUP BY s.id

      ORDER BY s.source_type, s.name
    `,
      )
      .all();
  }

  function listSyncRuns(userId, input = {}) {
    current(userId);

    if (input.source_id) {
      const source = getMiraSource(input.source_id);

      return db
        .prepare(
          `
        SELECT *
        FROM tax_knowledge_sync_runs
        WHERE source_id = ?
        ORDER BY started_at DESC, id DESC
        LIMIT 100
      `,
        )
        .all(source.id);
    }

    return db
      .prepare(
        `
      SELECT
        r.*,
        s.name AS source_name
      FROM tax_knowledge_sync_runs r
      JOIN agent_knowledge_sources s
        ON s.id = r.source_id
      WHERE s.agent_id = 'appeul-accountant-odoo'
      ORDER BY r.started_at DESC, r.id DESC
      LIMIT 100
    `,
      )
      .all();
  }

  return {
    syncSource,
    listSources,
    listSyncRuns,
  };
}

module.exports = {
  createMiraSync,
};
