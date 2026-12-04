const { randomUUID } = require('node:crypto');

const { extractPdfText } = require('./pdf-extractor.cjs');

function createKnowledgeExtraction({ db, current, extractor = extractPdfText }) {
  const active = new Set();

  function getVersion(versionId) {
    const version = db
      .prepare(
        `
      SELECT
        v.*,
        d.title,
        d.language
      FROM tax_knowledge_versions v
      JOIN tax_knowledge_documents d
        ON d.id = v.document_id
      JOIN agent_knowledge_sources s
        ON s.id = d.source_id
      WHERE v.id = ?
        AND s.agent_id = 'appeul-accountant-odoo'
    `,
      )
      .get(versionId);

    if (!version) {
      throw new Error('Document version not found.');
    }

    return version;
  }

  function listVersions(userId, input) {
    current(userId);

    return db
      .prepare(
        `
      SELECT
        v.id,
        v.document_id,
        d.title,
        d.language,
        v.version_label,
        v.content_type,
        v.content_hash,
        v.original_filename,
        v.acquisition_method,
        v.review_status,
        v.extraction_status,
        v.page_count,
        v.extraction_error,
        v.retrieved_at,
        d.reference_number,
        v.published_date,
        v.consolidated_date,
        v.effective_from,
        v.effective_to,
        v.verified_at,
        v.verified_by,
        v.extracted_at,
        v.superseded_by_version_id,
        v.superseded_at,
        v.effective_to_open
      FROM tax_knowledge_versions v
      JOIN tax_knowledge_documents d
        ON d.id = v.document_id
      JOIN agent_knowledge_sources s
        ON s.id = d.source_id
      WHERE d.source_id = ?
        AND s.agent_id = 'appeul-accountant-odoo'
      ORDER BY v.retrieved_at DESC, v.id DESC
    `,
      )
      .all(input.source_id);
  }

  async function extractVersion(userId, input) {
    current(userId);

    const version = getVersion(input.version_id);

    if (version.content_type !== 'application/pdf') {
      throw new Error('Only PDF extraction is currently supported.');
    }

    if (version.review_status !== 'pending') {
      throw new Error('Only pending document versions can be extracted.');
    }

    if (!version.original_content) {
      throw new Error('Original PDF content is unavailable.');
    }

    if (active.has(version.id)) {
      throw new Error('This document is already being processed.');
    }

    active.add(version.id);

    try {
      const result = await extractor(version.original_content);

      current(userId);

      const latest = getVersion(version.id);

      if (latest.review_status !== 'pending') {
        throw new Error('Document review status changed.');
      }

      const fullText = result.pages
        .map((page) => `[Page ${page.page_number}]\n${page.text}`)
        .join('\n\n');

      const status = result.requires_ocr ? 'partial' : 'completed';

      db.exec('BEGIN IMMEDIATE');

      try {
        db.prepare(
          `
          DELETE FROM tax_knowledge_sections
          WHERE version_id = ?
        `,
        ).run(version.id);

        const insert = db.prepare(`
          INSERT INTO tax_knowledge_sections (
            id,
            version_id,
            section_reference,
            heading,
            content,
            page_from,
            page_to,
            sort_order
          )
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `);

        for (const page of result.pages) {
          insert.run(
            randomUUID(),
            version.id,
            '',
            `Page ${page.page_number}`,
            page.text,
            page.page_number,
            page.page_number,
            page.page_number,
          );
        }

        db.prepare(
          `
          UPDATE tax_knowledge_versions
          SET
            extracted_text = ?,
            extraction_status = ?,
            page_count = ?,
            extracted_at = CURRENT_TIMESTAMP,
            extraction_error = ''
          WHERE id = ?
        `,
        ).run(fullText, status, result.page_count, version.id);

        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }

      return {
        version_id: version.id,
        status,
        page_count: result.page_count,
        empty_pages: result.empty_pages,
        requires_ocr: result.requires_ocr,
      };
    } catch (error) {
      try {
        db.prepare(
          `
          UPDATE tax_knowledge_versions
          SET
            extraction_status = 'failed',
            extraction_error = ?
          WHERE id = ?
            AND review_status = 'pending'
        `,
        ).run(String(error.message).slice(0, 1000), version.id);
      } catch {
        // Application may be shutting down.
      }

      throw error;
    } finally {
      active.delete(version.id);
    }
  }

  return {
    listVersions,
    extractVersion,
  };
}

module.exports = {
  createKnowledgeExtraction,
};
