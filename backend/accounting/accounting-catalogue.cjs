const { ACCOUNTANT_AGENT_ID } = require('../agents/agent-registry.cjs');

const { requireCompanyAccess } = require('../agents/agent-company-access.cjs');

function createAccountingCatalogue({ db, invoices, current }) {
  async function getCatalogue(userId, input) {
    current(userId);

    const scope = {
      agent_id: ACCOUNTANT_AGENT_ID,
      connection_id: input.connection_id,
      company_id: Number(input.company_id),
    };

    const assignment = requireCompanyAccess(db, userId, scope);

    const result = await invoices.readAccountingCatalogue(
      userId,
      assignment.connection_id,
      assignment.company_id,
      assignment.connection_revision,
    );

    current(userId);

    const verified = requireCompanyAccess(db, userId, scope);

    if (
      verified.assignment_id !== assignment.assignment_id ||
      verified.connection_revision !== result.connection_revision ||
      verified.company_id !== result.company_id
    ) {
      throw new Error('Company authorization changed. Please try again.');
    }

    return result;
  }

  return {
    getCatalogue,
  };
}

module.exports = {
  createAccountingCatalogue,
};
