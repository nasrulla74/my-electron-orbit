const { createDocumentRepository } = require('./document-repository.cjs');

const { optionalDate } = require('./document-validation.cjs');

function createDocumentVersionService(db, storage) {
  const documents = createDocumentRepository(db);

  function get(companyId, customerId, documentId, versionId) {
    return (
      db
        .prepare(
          `
      SELECT *
      FROM business_document_versions
      WHERE company_id = ?
      AND customer_id = ?
      AND document_id = ?
      AND id = ?
    `,
        )
        .get(companyId, customerId, documentId, versionId) || null
    );
  }

  function upload(companyId, customerId, documentId, sourcePath, input = {}) {
    let document = documents.get(companyId, customerId, documentId);

    if (!document) {
      throw new Error('Document not found.');
    }

    if (document.status !== 'active') {
      throw new Error('Restore the archived document before uploading.');
    }

    const file = storage.prepare(sourcePath);

    let stored = false;

    db.exec('BEGIN IMMEDIATE');

    try {
      document = documents.get(companyId, customerId, documentId);

      if (!document || document.status !== 'active') {
        throw new Error('Document is unavailable.');
      }

      const issueDate = optionalDate(input.issue_date ?? document.issue_date, 'issue date');

      const expiryDate = optionalDate(input.expiry_date ?? document.expiry_date, 'expiry date');

      if (issueDate && expiryDate && expiryDate < issueDate) {
        throw new Error('Expiry date cannot be earlier than issue date.');
      }

      const duplicate = db
        .prepare(
          `
        SELECT id
        FROM business_document_versions
        WHERE company_id = ?
        AND customer_id = ?
        AND document_id = ?
        AND checksum_sha256 = ?
      `,
        )
        .get(companyId, customerId, documentId, file.checksum_sha256);

      if (duplicate) {
        throw new Error('This file has already been uploaded.');
      }

      const sequence = db
        .prepare(
          `
        SELECT COALESCE(MAX(version_number), 0) + 1 AS next_version
        FROM business_document_versions
        WHERE company_id = ?
        AND customer_id = ?
        AND document_id = ?
      `,
        )
        .get(companyId, customerId, documentId);

      storage.store(file);
      stored = true;

      const result = db
        .prepare(
          `
        INSERT INTO business_document_versions (
          company_id,
          customer_id,
          document_id,
          version_number,
          original_filename,
          stored_filename,
          mime_type,
          file_size,
          checksum_sha256,
          issue_date,
          expiry_date,
          notes
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
        )
        .run(
          companyId,
          customerId,
          documentId,
          sequence.next_version,
          file.original_filename,
          file.stored_filename,
          file.mime_type,
          file.file_size,
          file.checksum_sha256,
          issueDate,
          expiryDate,
          String(input.notes ?? '').slice(0, 10000) || null,
        );

      db.prepare(
        `
        UPDATE business_customer_documents
        SET
          issue_date = ?,
          expiry_date = ?,
          updated_at = CURRENT_TIMESTAMP
        WHERE company_id = ?
        AND customer_id = ?
        AND id = ?
      `,
      ).run(issueDate, expiryDate, companyId, customerId, documentId);

      const version = get(companyId, customerId, documentId, Number(result.lastInsertRowid));

      db.exec('COMMIT');

      const { stored_filename, ...metadata } = version;

      return metadata;
    } catch (error) {
      db.exec('ROLLBACK');

      if (stored) {
        storage.remove(file.stored_filename);
      }

      throw error;
    }
  }

  function read(companyId, customerId, documentId, versionId) {
    const version = get(companyId, customerId, documentId, versionId);

    if (!version) {
      throw new Error('Document version not found.');
    }

    const buffer = storage.read(version.stored_filename, version.checksum_sha256);

    return {
      filename: version.original_filename,
      mime_type: version.mime_type,
      buffer,
    };
  }

  return {
    upload,
    read,
  };
}

module.exports = {
  createDocumentVersionService,
};
