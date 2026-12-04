const { randomUUID } = require('node:crypto');

function createAgentCompanies({ db, current, ensureConfig, invoices }) {
  function listCompanies(userId, input) {
    current(userId);

    const config = ensureConfig(userId, input.agent_id);

    return db
      .prepare(
        `
      SELECT
        ac.*,
        ic.name AS connection_name,
        ic.database_name AS database_name,
        CASE
          WHEN ac.connection_revision = ic.revision
          THEN 0
          ELSE 1
        END AS requires_review
      FROM agent_companies ac
      JOIN agent_configs cfg
        ON cfg.id = ac.config_id
      JOIN invoice_connections ic
        ON ic.id = ac.connection_id
        AND ic.user_id = cfg.user_id
      WHERE ac.config_id = ?
        AND cfg.user_id = ?
      ORDER BY ic.name, ac.company_name
    `,
      )
      .all(config.id, userId);
  }

  async function assignCompany(userId, input) {
    current(userId);

    const config = ensureConfig(userId, input.agent_id);

    const connectionId = String(input.connection_id || '').trim();

    const companyId = Number(input.company_id);

    if (!connectionId || !Number.isSafeInteger(companyId) || companyId <= 0) {
      throw new Error('Select a valid connection and company.');
    }

    const company = await invoices.validateAgentCompany(userId, connectionId, companyId);

    current(userId);

    const connection = db
      .prepare(
        `
      SELECT revision
      FROM invoice_connections
      WHERE id = ?
        AND user_id = ?
    `,
      )
      .get(connectionId, userId);

    if (!connection || connection.revision !== company.connection_revision) {
      throw new Error('Connection changed. Please try again.');
    }

    db.exec('BEGIN IMMEDIATE');

    try {
      db.prepare(
        `
        INSERT INTO agent_companies (
          id,
          config_id,
          connection_id,
          company_id,
          company_name,
          connection_revision,
          enabled
        )
        VALUES (?, ?, ?, ?, ?, ?, 1)
        ON CONFLICT(config_id, connection_id, company_id)
        DO UPDATE SET
          company_name = excluded.company_name,
          connection_revision = excluded.connection_revision,
          enabled = 1
      `,
      ).run(
        randomUUID(),
        config.id,
        connectionId,
        companyId,
        company.name,
        company.connection_revision,
      );

      db.prepare(
        `
        INSERT INTO agent_activity (
          id,
          config_id,
          event_type,
          description,
          metadata_json
        )
        VALUES (?, ?, ?, ?, ?)
      `,
      ).run(
        randomUUID(),
        config.id,
        'company_assigned',
        `Company assigned: ${company.name}`,
        JSON.stringify({
          connection_id: connectionId,
          company_id: companyId,
        }),
      );

      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }

    return listCompanies(userId, input);
  }

  function revokeCompany(userId, input) {
    current(userId);

    const config = ensureConfig(userId, input.agent_id);

    const assignment = db
      .prepare(
        `
      SELECT *
      FROM agent_companies
      WHERE id = ?
        AND config_id = ?
    `,
      )
      .get(input.assignment_id, config.id);

    if (!assignment) {
      throw new Error('Company assignment not found.');
    }

    db.exec('BEGIN IMMEDIATE');

    try {
      db.prepare(
        `
        UPDATE agent_companies
        SET enabled = 0
        WHERE id = ?
          AND config_id = ?
      `,
      ).run(assignment.id, config.id);

      db.prepare(
        `
        INSERT INTO agent_activity (
          id,
          config_id,
          event_type,
          description,
          metadata_json
        )
        VALUES (?, ?, ?, ?, ?)
      `,
      ).run(
        randomUUID(),
        config.id,
        'company_revoked',
        `Company access revoked: ${assignment.company_name}`,
        JSON.stringify({
          connection_id: assignment.connection_id,
          company_id: assignment.company_id,
        }),
      );

      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }

    return listCompanies(userId, input);
  }

  return {
    listCompanies,
    assignCompany,
    revokeCompany,
  };
}

module.exports = {
  createAgentCompanies,
};
