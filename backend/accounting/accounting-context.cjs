const { requireCompanyAccess } = require('../agents/agent-company-access.cjs');

const { ACCOUNTANT_AGENT_ID } = require('../agents/agent-registry.cjs');

const { resolveAccountingAdapter } = require('./accounting-adapter.cjs');

function createAccountingContext({ db, invoices, current }) {
  async function getContext(userId, input) {
    current(userId);

    const scope = {
      agent_id: ACCOUNTANT_AGENT_ID,
      connection_id: input.connection_id,
      company_id: Number(input.company_id),
    };

    const assignment = requireCompanyAccess(db, userId, scope);

    const company = await invoices.validateAgentCompany(
      userId,
      assignment.connection_id,
      assignment.company_id,
    );

    current(userId);

    // Revalidate authorization after the remote request.

    const verified = requireCompanyAccess(db, userId, scope);

    if (
      verified.assignment_id !== assignment.assignment_id ||
      verified.connection_revision !== company.connection_revision
    ) {
      throw new Error('Company authorization changed. Please try again.');
    }

    const adapter = resolveAccountingAdapter(company.version);

    return {
      agent_id: ACCOUNTANT_AGENT_ID,
      connection_id: verified.connection_id,
      connection_revision: verified.connection_revision,
      company_id: company.id,
      company_name: company.name,
      currency_id: company.currency_id?.[0] || null,
      currency_name: company.currency_id?.[1] || '',
      odoo_version: adapter.version,
      adapter: adapter.id,
      capabilities: adapter.capabilities,
      verified_at: new Date().toISOString(),
    };
  }

  return {
    getContext,
  };
}

module.exports = {
  createAccountingContext,
};
