function resolveKnowledgeDateRange(input) {
  const taxYear = input.tax_year;
  const asOfDate = input.as_of_date;

  if (taxYear && asOfDate) {
    throw new Error('Choose either a tax year or a specific date.');
  }

  if (asOfDate) {
    if (typeof asOfDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(asOfDate)) {
      throw new Error('Invalid search date.');
    }

    const date = new Date(`${asOfDate}T00:00:00Z`);

    if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== asOfDate) {
      throw new Error('Invalid search date.');
    }

    return {
      date_from: asOfDate,
      date_to: asOfDate,
    };
  }

  if (taxYear) {
    const year = Number(taxYear);

    if (!Number.isSafeInteger(year) || year < 2020 || year > 2100) {
      throw new Error('Invalid income tax year.');
    }

    return {
      date_from: `${year}-01-01`,
      date_to: `${year}-12-31`,
    };
  }

  return {
    date_from: null,
    date_to: null,
  };
}

function createKnowledgeSearch({ db, current }) {
  function getDocumentPage(userId, input) {
    current(userId);

    const versionId = String(input.version_id || '');

    const pageNumber = Number(input.page_number || 1);

    if (!versionId || !Number.isSafeInteger(pageNumber) || pageNumber < 1) {
      throw new Error('Invalid document page.');
    }

    const version = db
      .prepare(
        `
      SELECT
        v.id,
        v.source_url,
        v.page_count,
        v.review_status,
        v.extraction_status,
        v.content_hash,
        d.title,
        d.language,
        d.document_type,
        d.reference_number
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

    if (!['completed', 'partial'].includes(version.extraction_status)) {
      throw new Error('Extract the document text before opening it.');
    }

    if (pageNumber > version.page_count) {
      throw new Error('Page number is out of range.');
    }

    const page = db
      .prepare(
        `
      SELECT
        id,
        heading,
        content,
        page_from,
        page_to,
        section_reference
      FROM tax_knowledge_sections
      WHERE version_id = ?
        AND page_from = ?
      ORDER BY sort_order
      LIMIT 1
    `,
      )
      .get(versionId, pageNumber);

    if (!page) {
      throw new Error('Document page not found.');
    }

    return {
      document: version,
      page,
    };
  }

  function searchKnowledge(userId, input) {
    current(userId);

    const query = String(input.query || '').trim();

    if (query.length < 2 || query.length > 300) {
      throw new Error('Enter a search term between 2 and 300 characters.');
    }

    const includePending = input.include_pending === true;
    const sourceId = String(input.source_id || '');
    const dateRange = resolveKnowledgeDateRange(input);

    return db
      .prepare(
        `
      SELECT
        sec.id AS section_id,
        sec.version_id,

        d.title,
        d.document_type,
        d.language,
        d.reference_number,

        v.source_url,
        v.review_status,
        v.extraction_status,
        v.version_label,
        v.effective_from,
        v.effective_to,
        v.effective_to_open,
        sec.heading,
        sec.section_reference,
        sec.page_from,
        sec.page_to,
        v.superseded_by_version_id,
v.superseded_at,

        SUBSTR(
          sec.content,
          MAX(
            1,
            INSTR(
              LOWER(sec.content),
              LOWER(?)
            ) - 100
          ),
          500
        ) AS excerpt

      FROM tax_knowledge_sections sec

      JOIN tax_knowledge_versions v
        ON v.id = sec.version_id

      JOIN tax_knowledge_documents d
        ON d.id = v.document_id

      JOIN agent_knowledge_sources s
        ON s.id = d.source_id

      WHERE s.agent_id = 'appeul-accountant-odoo'

        AND v.extraction_status = 'completed'

        AND (
  v.review_status = 'verified'

  OR (
    ? = 1
    AND v.review_status = 'pending'
  )

  OR (
    ? = 1
    AND v.review_status = 'superseded'
    AND v.effective_from IS NOT NULL
    AND v.effective_to IS NOT NULL
    AND v.effective_to_open = 0
  )
)

        AND (
          ? = ''
          OR d.source_id = ?
        )

        AND (
          ? IS NULL
          OR (
            v.review_status IN ('verified', 'superseded')

            AND v.effective_from IS NOT NULL
            AND v.effective_from <= ?

            AND (
              (
                v.effective_to IS NOT NULL
                AND v.effective_to >= ?
              )
              OR (
                v.effective_to IS NULL
                AND v.effective_to_open = 1
              )
            )
          )
        )

        AND INSTR(
          LOWER(sec.content),
          LOWER(?)
        ) > 0

      ORDER BY
        CASE
          WHEN v.review_status = 'verified'
          THEN 0
          ELSE 1
        END,
        d.title,
        sec.sort_order

      LIMIT 50
    `,
      )
      .all(
        query,

        includePending ? 1 : 0,

        dateRange.date_from !== null ? 1 : 0,

        sourceId,
        sourceId,

        dateRange.date_from,
        dateRange.date_to,
        dateRange.date_from,

        query,
      );
  }

  return {
    getDocumentPage,
    searchKnowledge,
  };
}

module.exports = {
  createKnowledgeSearch,
};
