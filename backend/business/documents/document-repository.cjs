const { validateDocument, documentCategories } = require('./document-validation.cjs');

function createDocumentRepository(db) {
  function verifyCustomer(companyId, customerId) {
    const customer = db
      .prepare(
        `
      SELECT id
      FROM business_customers
      WHERE company_id = ?
      AND id = ?
    `,
      )
      .get(companyId, customerId);

    if (!customer) {
      throw new Error('Customer not found.');
    }
  }

  function get(companyId, customerId, documentId) {
    return (
      db
        .prepare(
          `
      SELECT *
      FROM business_customer_documents
      WHERE company_id = ?
      AND customer_id = ?
      AND id = ?
    `,
        )
        .get(companyId, customerId, documentId) || null
    );
  }

  function list(companyId, customerId, input = {}) {
    verifyCustomer(companyId, customerId);

    const conditions = ['d.company_id = ?', 'd.customer_id = ?'];

    const parameters = [companyId, customerId];

    const status = input.status || 'active';
    const category = input.category || 'all';
    const search = String(input.search ?? '').trim();

    if (status !== 'all') {
      if (!['active', 'archived'].includes(status)) {
        throw new Error('Invalid document status.');
      }

      conditions.push('d.status = ?');
      parameters.push(status);
    }

    if (category !== 'all') {
      if (!documentCategories.includes(category)) {
        throw new Error('Invalid document category.');
      }

      conditions.push('d.category = ?');
      parameters.push(category);
    }

    if (search) {
      const pattern = `%${search}%`;

      conditions.push(`
        (
          d.title LIKE ?
          OR d.reference_number LIKE ?
          OR d.issuing_authority LIKE ?
        )
      `);

      parameters.push(pattern, pattern, pattern);
    }

    return db
      .prepare(
        `
      SELECT
        d.*,

        (
          SELECT COUNT(*)
          FROM business_document_versions v
          WHERE v.document_id = d.id
          AND v.company_id = d.company_id
          AND v.customer_id = d.customer_id
        ) AS version_count,

        (
          SELECT MAX(v.version_number)
          FROM business_document_versions v
          WHERE v.document_id = d.id
          AND v.company_id = d.company_id
          AND v.customer_id = d.customer_id
        ) AS latest_version

      FROM business_customer_documents d

      WHERE ${conditions.join(' AND ')}

      ORDER BY
        d.title COLLATE NOCASE ASC,
        d.id DESC
    `,
      )
      .all(...parameters);
  }

  function create(companyId, customerId, input) {
    verifyCustomer(companyId, customerId);

    const data = validateDocument(input);

    const record = {
      company_id: companyId,
      customer_id: customerId,
      ...data,
    };

    const fields = Object.keys(record);

    const result = db
      .prepare(
        `
      INSERT INTO business_customer_documents (
        ${fields.join(', ')}
      )
      VALUES (
        ${fields.map(() => '?').join(', ')}
      )
    `,
      )
      .run(...Object.values(record));

    return get(companyId, customerId, Number(result.lastInsertRowid));
  }

  function update(companyId, customerId, documentId, input) {
    const existing = get(companyId, customerId, documentId);

    if (!existing) {
      throw new Error('Document not found.');
    }

    const data = validateDocument({
      ...existing,
      ...input,
    });

    const fields = Object.keys(data);

    db.prepare(
      `
      UPDATE business_customer_documents
      SET
        ${fields.map((field) => `${field} = ?`).join(', ')},
        updated_at = CURRENT_TIMESTAMP
      WHERE company_id = ?
      AND customer_id = ?
      AND id = ?
    `,
    ).run(...Object.values(data), companyId, customerId, documentId);

    return get(companyId, customerId, documentId);
  }

  function changeStatus(companyId, customerId, documentId, status) {
    if (!['active', 'archived'].includes(status)) {
      throw new Error('Invalid document status.');
    }

    const result = db
      .prepare(
        `
      UPDATE business_customer_documents
      SET
        status = ?,
        updated_at = CURRENT_TIMESTAMP
      WHERE company_id = ?
      AND customer_id = ?
      AND id = ?
    `,
      )
      .run(status, companyId, customerId, documentId);

    if (!result.changes) {
      throw new Error('Document not found.');
    }

    return get(companyId, customerId, documentId);
  }

  function archive(companyId, customerId, documentId) {
    return changeStatus(companyId, customerId, documentId, 'archived');
  }

  function restore(companyId, customerId, documentId) {
    return changeStatus(companyId, customerId, documentId, 'active');
  }

  function versions(companyId, customerId, documentId) {
    if (!get(companyId, customerId, documentId)) {
      throw new Error('Document not found.');
    }

    return db
      .prepare(
        `
      SELECT
        id,
        version_number,
        original_filename,
        mime_type,
        file_size,
        checksum_sha256,
        issue_date,
        expiry_date,
        notes,
        created_at
      FROM business_document_versions
      WHERE company_id = ?
      AND customer_id = ?
      AND document_id = ?
      ORDER BY version_number DESC
    `,
      )
      .all(companyId, customerId, documentId);
  }

  return {
    list,
    get,
    create,
    update,
    archive,
    restore,
    versions,
  };
}

module.exports = {
  createDocumentRepository,
};
