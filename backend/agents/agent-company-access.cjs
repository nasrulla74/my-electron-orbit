function requireCompanyAccess(db, userId, input) {
  const agentId = String(input.agent_id || '');
  const connectionId = String(input.connection_id || '');
  const companyId = Number(input.company_id);

  if (!agentId || !connectionId || !Number.isSafeInteger(companyId) || companyId <= 0) {
    throw new Error('Invalid accounting company.');
  }

  const assignment = db
    .prepare(
      `
    SELECT
      ac.id AS assignment_id,
      ac.connection_id,
      ac.company_id,
      ac.company_name,
      ac.connection_revision,
      ac.enabled AS company_enabled,
      cfg.enabled AS agent_enabled,
      ic.revision AS current_revision
    FROM agent_companies ac
    JOIN agent_configs cfg
      ON cfg.id = ac.config_id
    JOIN invoice_connections ic
      ON ic.id = ac.connection_id
      AND ic.user_id = cfg.user_id
    WHERE cfg.user_id = ?
      AND cfg.agent_id = ?
      AND ac.connection_id = ?
      AND ac.company_id = ?
  `,
    )
    .get(userId, agentId, connectionId, companyId);

  if (!assignment) {
    throw new Error('Company is not assigned to this agent.');
  }

  if (!assignment.agent_enabled) {
    throw new Error('Agent is disabled.');
  }

  if (!assignment.company_enabled) {
    throw new Error('Company authorization has been revoked.');
  }

  if (assignment.connection_revision !== assignment.current_revision) {
    throw new Error('Odoo connection changed. Reauthorize this company.');
  }

  return assignment;
}

module.exports = {
  requireCompanyAccess,
};
