const TOOL_CATALOGUE = Object.freeze([
  { name: 'accounting.read', approval_required: false },
  { name: 'accounting.reports', approval_required: false },
  { name: 'accounting.propose', approval_required: false },
  { name: 'accounting.write', approval_required: true },
  { name: 'reconciliation.read', approval_required: false },
  { name: 'reconciliation.execute', approval_required: true },
  { name: 'tax.knowledge', approval_required: false },
  { name: 'tax.calculate', approval_required: false },
  { name: 'tax.prepare', approval_required: false },
  { name: 'tax.submit', approval_required: true },
]);

function listAgentTools() {
  return TOOL_CATALOGUE.map((tool) => ({
    ...tool,
    available: false,
  }));
}

module.exports = {
  listAgentTools,
};
