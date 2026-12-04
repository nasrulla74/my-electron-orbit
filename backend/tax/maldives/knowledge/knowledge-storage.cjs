const { randomUUID } = require('node:crypto');

function storeKnowledgeDocument(db, downloaded) {
  const source = db
    .prepare(
      `
    SELECT id, name, source_type
    FROM agent_knowledge_sources
    WHERE id = ?
  `,
    )
    .get(downloaded.source_id);

  if (!source) {
    throw new Error('Knowledge source is not registered.');
  }

  db.exec('BEGIN IMMEDIATE');

  try {
    const documentKey = downloaded.document_key || 'source-page';

    const title = downloaded.title || source.name;

    const language = downloaded.language || 'en';

    db.prepare(
      `
      INSERT INTO tax_knowledge_documents (
        id,
        source_id,
        document_key,
        title,
        document_type,
        language
      )
      VALUES (?, ?, ?, ?, ?, ?)

      ON CONFLICT (
        source_id,
        document_key,
        language
      )
      DO NOTHING
    `,
    ).run(randomUUID(), source.id, documentKey, title, source.source_type, language);

    const document = db
      .prepare(
        `
      SELECT *
      FROM tax_knowledge_documents
      WHERE source_id = ?
        AND document_key = ?
        AND language = ?
    `,
      )
      .get(source.id, documentKey, language);

    const existing = db
      .prepare(
        `
      SELECT id
      FROM tax_knowledge_versions
      WHERE document_id = ?
        AND content_hash = ?
    `,
      )
      .get(document.id, downloaded.content_hash);

    if (existing) {
      db.exec('COMMIT');

      return {
        document_id: document.id,
        version_id: existing.id,
        status: 'unchanged',
      };
    }

    const versionId = randomUUID();

    db.prepare(
      `
      INSERT INTO tax_knowledge_versions (
        id,
        document_id,
        source_url,
        content_hash,
        content_type,
        original_content,
        review_status,
        retrieved_at,
        acquisition_method,
        original_filename
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
    ).run(
      versionId,
      document.id,
      downloaded.source_url,
      downloaded.content_hash,
      downloaded.content_type,
      downloaded.content,
      'pending',
      downloaded.retrieved_at,
      downloaded.acquisition_method || 'online',
      downloaded.original_filename || '',
    );

    db.prepare(
      `
      UPDATE tax_knowledge_documents
      SET updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `,
    ).run(document.id);

    db.exec('COMMIT');

    return {
      document_id: document.id,
      version_id: versionId,
      status: 'created',
    };
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

module.exports = {
  storeKnowledgeDocument,
};
