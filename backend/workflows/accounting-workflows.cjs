const { randomUUID } = require('node:crypto');

function createInvoiceWorkflows({ db, current, getOptions }) {
  // Database structure

  db.exec(`
        CREATE TABLE IF NOT EXISTS invoice_workflows (
            id TEXT PRIMARY KEY,
            user_id INTEGER NOT NULL REFERENCES users(id),
            name TEXT NOT NULL,
            description TEXT NOT NULL DEFAULT '',
            connection_id TEXT NOT NULL REFERENCES invoice_connections(id),
            company_id INTEGER NOT NULL,
            company_name TEXT NOT NULL,
            journal_id INTEGER NOT NULL,
            journal_name TEXT NOT NULL,
            document_type TEXT NOT NULL,
            ai_provider TEXT NOT NULL,
            ai_model TEXT NOT NULL,
            prompt TEXT NOT NULL,
            output_format TEXT NOT NULL,
            archived INTEGER NOT NULL DEFAULT 0,
            revision TEXT NOT NULL,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );

        CREATE INDEX IF NOT EXISTS invoice_workflows_owner
        ON invoice_workflows(user_id, archived);
    `);

  const columns = db.prepare('PRAGMA table_info(invoice_imports)').all();

  if (!columns.some((row) => row.name === 'workflow_id')) {
    db.exec(`
            ALTER TABLE invoice_imports
            ADD COLUMN workflow_id TEXT
            REFERENCES invoice_workflows(id);
        `);
  }

  if (!columns.some((row) => row.name === 'workflow_snapshot')) {
    db.exec(`
            ALTER TABLE invoice_imports
            ADD COLUMN workflow_snapshot TEXT;
        `);
  }

  db.exec(`
        CREATE INDEX IF NOT EXISTS invoice_imports_workflow
        ON invoice_imports(user_id, workflow_id);
    `);

  // Validation

  function clean(value, maximum, required = false) {
    const result = String(value ?? '').trim();

    if (required && !result) {
      throw new Error('Complete all required workflow fields.');
    }

    if (result.length > maximum) {
      throw new Error('A workflow field exceeds its maximum length.');
    }

    return result;
  }

  // List workflows

  function listWorkflows(user) {
    current(user);

    return db
      .prepare(
        `
            SELECT
                w.*,
                c.name AS connection_name,
                COUNT(i.id) AS import_count
            FROM invoice_workflows w
            JOIN invoice_connections c
                ON c.id = w.connection_id
                AND c.user_id = w.user_id
            LEFT JOIN invoice_imports i
                ON i.workflow_id = w.id
                AND i.user_id = w.user_id
            WHERE w.user_id = ?
            GROUP BY w.id, c.name
            ORDER BY w.archived ASC, w.name ASC
        `,
      )
      .all(user);
  }

  // Get individual workflow

  function getWorkflow(user, input) {
    current(user);

    const row = db
      .prepare(
        `
            SELECT *
            FROM invoice_workflows
            WHERE id = ?
                AND user_id = ?
        `,
      )
      .get(input.id, user);

    if (!row) {
      throw new Error('Workflow not found.');
    }

    return row;
  }

  // Create or update workflow

  async function saveWorkflow(user, input, signal) {
    current(user);

    const existing = input.id ? getWorkflow(user, input) : null;

    if (existing && existing.revision !== input.revision) {
      throw new Error('Workflow has changed. Refresh and try again.');
    }

    const name = clean(input.name, 120, true);

    const description = clean(input.description, 2000);

    const prompt = clean(input.prompt, 30000, true);

    const outputFormat = clean(input.output_format, 10000, true);

    const connectionId = clean(input.connection_id, 100, true);

    const companyId = Number(input.company_id);
    const journalId = Number(input.journal_id);
    const documentType = input.document_type;

    if (!['out_invoice', 'in_invoice'].includes(documentType)) {
      throw new Error('Choose a valid document type.');
    }

    if (
      !Number.isSafeInteger(companyId) ||
      companyId <= 0 ||
      !Number.isSafeInteger(journalId) ||
      journalId <= 0
    ) {
      throw new Error('Choose a valid company and journal.');
    }

    // Validate Odoo connection

    const connection = db
      .prepare(
        `
            SELECT id
            FROM invoice_connections
            WHERE id = ?
                AND user_id = ?
        `,
      )
      .get(connectionId, user);

    if (!connection) {
      throw new Error('Odoo connection not found.');
    }

    // Validate AI connection and model

    const provider = clean(input.ai_provider, 100, true);

    const model = clean(input.ai_model, 300, true);

    const aiConnection = db
      .prepare(
        `
            SELECT models_json
            FROM ai_connections
            WHERE user_id = ?
                AND provider = ?
        `,
      )
      .get(user, provider);

    if (!aiConnection || !JSON.parse(aiConnection.models_json).some((row) => row.id === model)) {
      throw new Error('Choose a configured AI provider and model.');
    }

    // Validate company and journal against Odoo

    const options = await getOptions(
      user,
      {
        connection: connectionId,
        company: companyId,
        kind: documentType,
      },
      signal,
    );

    current(user);

    const company = options.companies.find((row) => Number(row.id) === companyId);

    const journal = options.journals.find(
      (row) =>
        Number(row.id) === journalId &&
        row.type === (documentType === 'out_invoice' ? 'sale' : 'purchase'),
    );

    if (!company || !journal) {
      throw new Error('Invalid company or invoice journal.');
    }

    const now = new Date().toISOString();

    const workflowId = existing?.id || randomUUID();

    const revision = randomUUID();

    const values = [
      name,
      description,
      connectionId,
      companyId,
      company.name,
      journalId,
      journal.name,
      documentType,
      provider,
      model,
      prompt,
      outputFormat,
      revision,
      now,
    ];

    if (existing) {
      const result = db
        .prepare(
          `
                UPDATE invoice_workflows SET
                    name = ?,
                    description = ?,
                    connection_id = ?,
                    company_id = ?,
                    company_name = ?,
                    journal_id = ?,
                    journal_name = ?,
                    document_type = ?,
                    ai_provider = ?,
                    ai_model = ?,
                    prompt = ?,
                    output_format = ?,
                    revision = ?,
                    updated_at = ?
                WHERE id = ?
                    AND user_id = ?
                    AND revision = ?
            `,
        )
        .run(...values, workflowId, user, existing.revision);

      if (!result.changes) {
        throw new Error('Workflow changed. Refresh and try again.');
      }
    } else {
      db.prepare(
        `
                INSERT INTO invoice_workflows (
                    name,
                    description,
                    connection_id,
                    company_id,
                    company_name,
                    journal_id,
                    journal_name,
                    document_type,
                    ai_provider,
                    ai_model,
                    prompt,
                    output_format,
                    revision,
                    updated_at,
                    id,
                    user_id,
                    created_at
                ) VALUES (
                    ?, ?, ?, ?, ?, ?, ?, ?, ?,
                    ?, ?, ?, ?, ?, ?, ?, ?
                )
            `,
      ).run(...values, workflowId, user, now);
    }

    return getWorkflow(user, {
      id: workflowId,
    });
  }

  // Archive or restore workflow

  function archiveWorkflow(user, input) {
    current(user);

    const workflow = getWorkflow(user, input);

    if (workflow.revision !== input.revision) {
      throw new Error('Workflow has changed. Refresh first.');
    }

    if (typeof input.archived !== 'boolean') {
      throw new Error('Invalid archive status.');
    }

    const result = db
      .prepare(
        `
            UPDATE invoice_workflows
            SET
                archived = ?,
                revision = ?,
                updated_at = ?
            WHERE id = ?
                AND user_id = ?
                AND revision = ?
        `,
      )
      .run(
        input.archived ? 1 : 0,
        randomUUID(),
        new Date().toISOString(),
        workflow.id,
        user,
        workflow.revision,
      );

    if (!result.changes) {
      throw new Error('Workflow changed. Refresh first.');
    }

    return getWorkflow(user, {
      id: workflow.id,
    });
  }

  function workflowHistory(user, input) {
    current(user);

    const workflow = getWorkflow(user, {
      id: input.id,
    });

    return db
      .prepare(
        `
        SELECT
            id,
            filename,
            state,
            step,
            created_at
        FROM invoice_imports
        WHERE user_id = ?
            AND workflow_id = ?
        ORDER BY created_at DESC, id DESC
    `,
      )
      .all(user, workflow.id);
  }

  return {
    listWorkflows,
    getWorkflow,
    saveWorkflow,
    archiveWorkflow,
    workflowHistory,
  };
}

module.exports = {
  createInvoiceWorkflows,
};
