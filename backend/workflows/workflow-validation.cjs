const { parse, missing } = require('../invoices/review-text.cjs');

function validateWorkflowDestination(row, input) {
  // Preserve existing manual imports.

  if (!row.workflow_id) {
    return input;
  }

  if (!row.workflow_snapshot) {
    throw new Error('Workflow configuration is missing.');
  }

  const snapshot = JSON.parse(row.workflow_snapshot);

  if (snapshot.id !== row.workflow_id) {
    throw new Error('Invalid workflow configuration.');
  }

  if (row.state === 'scanned') {
    if (!row.data.workflow_extraction) {
      throw new Error('Complete AI extraction first.');
    }

    if (input.review_text !== row.data.review_text) {
      throw new Error('Save your review changes before validating.');
    }

    const requiredFields = missing(input.review_text);

    if (requiredFields.length) {
      throw new Error('Complete required fields: ' + requiredFields.join(', '));
    }

    const parsed = parse(input.review_text, true);

    if (parsed.journal !== `#${snapshot.journal_id}`) {
      throw new Error('The journal must match the saved workflow.');
    }
  }

  return {
    ...input,
    connection: snapshot.connection_id,
    company: snapshot.company_id,
    kind: snapshot.document_type,
  };
}

module.exports = {
  validateWorkflowDestination,
};
