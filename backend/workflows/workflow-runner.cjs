function createWorkflowResolver({ current, getWorkflow }) {
  return function resolveWorkflow(user, input) {
    current(user);

    // Preserve support for existing manual imports.
    if (!input.workflow_id) {
      return null;
    }

    const workflow = getWorkflow(user, {
      id: input.workflow_id,
    });

    if (workflow.archived) {
      throw new Error('Restore this workflow before running it.');
    }

    if (workflow.revision !== input.workflow_revision) {
      throw new Error('Workflow configuration has changed. Refresh and try again.');
    }

    const snapshot = {
      id: workflow.id,
      revision: workflow.revision,
      name: workflow.name,
      connection_id: workflow.connection_id,
      company_id: workflow.company_id,
      company_name: workflow.company_name,
      journal_id: workflow.journal_id,
      journal_name: workflow.journal_name,
      document_type: workflow.document_type,
      ai_provider: workflow.ai_provider,
      ai_model: workflow.ai_model,
      prompt: workflow.prompt,
      output_format: workflow.output_format,
      captured_at: new Date().toISOString(),
    };

    return {
      id: workflow.id,
      kind: workflow.document_type,
      snapshot: JSON.stringify(snapshot),
    };
  };
}

module.exports = {
  createWorkflowResolver,
};
