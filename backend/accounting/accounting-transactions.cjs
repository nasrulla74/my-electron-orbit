const { ACCOUNTANT_AGENT_ID } = require('../agents/agent-registry.cjs');

const { requireCompanyAccess } = require('../agents/agent-company-access.cjs');

const { validatePeriod, validatePagination } = require('./accounting-validation.cjs');

function createAccountingTransactions({ db, invoices, current }) {
  async function listTransactions(userId, input) {
    current(userId);

    const period = validatePeriod(input);
    const pagination = validatePagination(input);

    const scope = {
      agent_id: ACCOUNTANT_AGENT_ID,
      connection_id: input.connection_id,
      company_id: Number(input.company_id),
    };

    const assignment = requireCompanyAccess(db, userId, scope);

    const result = await invoices.readAccountingTransactions(
      userId,
      assignment.connection_id,
      assignment.company_id,
      assignment.connection_revision,
      {
        ...period,
        ...pagination,
        state: input.state || 'all',
        move_type: input.move_type || 'all',
      },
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

  async function getTransaction(userId, input) {
    current(userId);

    const period = validatePeriod(input);

    const moveId = Number(input.move_id);

    if (!Number.isSafeInteger(moveId) || moveId <= 0) {
      throw new Error('Invalid transaction ID.');
    }

    const scope = {
      agent_id: ACCOUNTANT_AGENT_ID,
      connection_id: input.connection_id,
      company_id: Number(input.company_id),
    };

    const assignment = requireCompanyAccess(db, userId, scope);

    if (assignment.connection_revision !== input.connection_revision) {
      throw new Error('Company selection has changed. Select the company again.');
    }

    const result = await invoices.readAccountingTransaction(
      userId,
      assignment.connection_id,
      assignment.company_id,
      assignment.connection_revision,
      {
        ...period,
        move_id: moveId,
      },
    );

    current(userId);

    const verified = requireCompanyAccess(db, userId, scope);

    if (
      verified.assignment_id !== assignment.assignment_id ||
      verified.connection_revision !== result.connection_revision ||
      verified.company_id !== result.company_id ||
      result.id !== moveId
    ) {
      throw new Error('Transaction authorization changed. Please try again.');
    }

    return result;
  }

  return {
    listTransactions,
    getTransaction,
  };
}

module.exports = {
  createAccountingTransactions,
};
