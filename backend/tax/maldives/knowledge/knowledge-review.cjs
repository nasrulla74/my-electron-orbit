const { randomUUID } = require('node:crypto');

function optionalDate(value) {
  if (!value) return null;

  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new Error('Invalid document date.');
  }

  const date = new Date(`${value}T00:00:00Z`);

  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new Error('Invalid document date.');
  }

  return value;
}

function createKnowledgeReview({ db, current }) {
  function reviewVersion(userId, input) {
    current(userId);

    const versionId = String(input.version_id || '');

    const decision = input.decision;

    if (!['verified', 'rejected'].includes(decision)) {
      throw new Error('Invalid review decision.');
    }

    const notes = String(input.notes || '').trim();

    if (!notes || notes.length > 5000) {
      throw new Error('Enter review notes of up to 5,000 characters.');
    }

    const version = db
      .prepare(
        `
      SELECT
        v.id,
        v.document_id,
        v.review_status,
        v.extraction_status,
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

    if (version.review_status !== 'pending') {
      throw new Error('This document has already been reviewed.');
    }

    const reference = String(input.reference_number || '').trim();

    const versionLabel = String(input.version_label || '').trim();

    if (reference.length > 200 || versionLabel.length > 200) {
      throw new Error('Document reference is too long.');
    }

    const publishedDate = optionalDate(input.published_date);

    const consolidatedDate = optionalDate(input.consolidated_date);

    const effectiveFrom = optionalDate(input.effective_from);

    const effectiveTo = optionalDate(input.effective_to);
    const effectiveToOpen = input.effective_to_open === true ? 1 : 0;

    if (effectiveToOpen && (!effectiveFrom || effectiveTo)) {
      throw new Error('An open-ended effective period requires a start date and no end date.');
    }

    if (effectiveFrom && effectiveTo && effectiveTo < effectiveFrom) {
      throw new Error('Invalid effective date range.');
    }

    if (decision === 'verified') {
      if (version.extraction_status !== 'completed') {
        throw new Error('Complete document extraction before verification.');
      }

      if (input.confirmed !== true) {
        throw new Error('Confirm the original document and extracted text have been reviewed.');
      }

      if (!reference) {
        throw new Error('Enter the official document reference.');
      }

      if (version.reference_number && version.reference_number !== reference) {
        throw new Error('The reference differs from the existing document reference.');
      }
    }

    const now = new Date().toISOString();

    db.exec('BEGIN IMMEDIATE');

    try {
      const updated = db
        .prepare(
          `
        UPDATE tax_knowledge_versions
        SET
          review_status = ?,
          version_label = ?,
          published_date = ?,
          consolidated_date = ?,
          effective_from = ?,
          effective_to = ?,
          effective_to_open = ?,
          verified_at = ?,
          verified_by = ?
        WHERE id = ?
          AND review_status = 'pending'
      `,
        )
        .run(
          decision,
          versionLabel,
          publishedDate,
          consolidatedDate,
          effectiveFrom,
          effectiveTo,
          effectiveToOpen,
          decision === 'verified' ? now : null,
          decision === 'verified' ? userId : null,
          version.id,
        );

      if (updated.changes !== 1) {
        throw new Error('Document review status changed.');
      }

      if (decision === 'verified') {
        db.prepare(
          `
          UPDATE tax_knowledge_documents
          SET
            reference_number = ?,
            updated_at = CURRENT_TIMESTAMP
          WHERE id = ?
            AND reference_number = ''
        `,
        ).run(reference, version.document_id);
      }

      db.prepare(
        `
        INSERT INTO tax_knowledge_reviews (
          id,
          version_id,
          user_id,
          decision,
          notes,
          created_at
        )
        VALUES (?, ?, ?, ?, ?, ?)
      `,
      ).run(randomUUID(), version.id, userId, decision, notes, now);

      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }

    return {
      version_id: version.id,
      review_status: decision,
      reviewed_at: now,
    };
  }

  function listReviews(userId, input) {
    current(userId);

    return db
      .prepare(
        `
      SELECT
        r.id,
        r.version_id,
        r.user_id,
        r.decision,
        r.notes,
        r.created_at
      FROM tax_knowledge_reviews r
      JOIN tax_knowledge_versions v
        ON v.id = r.version_id
      JOIN tax_knowledge_documents d
        ON d.id = v.document_id
      JOIN agent_knowledge_sources s
        ON s.id = d.source_id
      WHERE r.version_id = ?
        AND s.agent_id = 'appeul-accountant-odoo'
      ORDER BY r.created_at DESC
    `,
      )
      .all(input.version_id);
  }
  function updateEffectivePeriod(userId, input) {
    current(userId);

    const version = db
      .prepare(
        `
    SELECT
      v.id,
      v.review_status,
      v.verified_by,
      v.effective_from,
      v.effective_to,
      v.effective_to_open
    FROM tax_knowledge_versions v
    JOIN tax_knowledge_documents d
      ON d.id = v.document_id
    JOIN agent_knowledge_sources s
      ON s.id = d.source_id
    WHERE v.id = ?
      AND s.agent_id = 'appeul-accountant-odoo'
  `,
      )
      .get(input.version_id);

    if (!version) {
      throw new Error('Document version not found.');
    }

    if (version.review_status !== 'verified') {
      throw new Error('Only verified documents can be updated.');
    }

    if (version.verified_by !== userId) {
      throw new Error('Only the original reviewer can revise this document.');
    }

    if (input.confirmed !== true) {
      throw new Error('Confirm the revised effective period.');
    }

    const notes = String(input.notes || '').trim();

    if (!notes || notes.length > 5000) {
      throw new Error('Provide a reason and supporting reference for the correction.');
    }

    const effectiveFrom = optionalDate(input.effective_from);

    const effectiveTo = optionalDate(input.effective_to);

    const effectiveToOpen = input.effective_to_open === true ? 1 : 0;

    if (effectiveFrom && effectiveTo && effectiveTo < effectiveFrom) {
      throw new Error('Invalid effective period.');
    }

    if (effectiveToOpen && (!effectiveFrom || effectiveTo)) {
      throw new Error('An open-ended period requires a start date and no end date.');
    }

    const previous = {
      effective_from: version.effective_from,
      effective_to: version.effective_to,
      effective_to_open: version.effective_to_open,
    };

    const revised = {
      effective_from: effectiveFrom,
      effective_to: effectiveTo,
      effective_to_open: effectiveToOpen,
    };

    if (JSON.stringify(previous) === JSON.stringify(revised)) {
      return {
        version_id: version.id,
        status: 'unchanged',
      };
    }

    const auditNotes = [
      'Effective period revised.',
      '',
      `Previous: ${JSON.stringify(previous)}`,
      `Revised: ${JSON.stringify(revised)}`,
      '',
      `Reason: ${notes}`,
    ].join('\n');

    db.exec('BEGIN IMMEDIATE');

    try {
      const result = db
        .prepare(
          `
      UPDATE tax_knowledge_versions
      SET
        effective_from = ?,
        effective_to = ?,
        effective_to_open = ?
      WHERE id = ?
        AND review_status = 'verified'
        AND verified_by = ?
    `,
        )
        .run(effectiveFrom, effectiveTo, effectiveToOpen, version.id, userId);

      if (result.changes !== 1) {
        throw new Error('Document authorization or status changed.');
      }

      db.prepare(
        `
      INSERT INTO tax_knowledge_reviews (
        id,
        version_id,
        user_id,
        decision,
        notes,
        created_at
      )
      VALUES (?, ?, ?, ?, ?, ?)
    `,
      ).run(randomUUID(), version.id, userId, 'verified', auditNotes, new Date().toISOString());

      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }

    return {
      version_id: version.id,
      status: 'updated',
      ...revised,
    };
  }

  function supersedeVersion(userId, input) {
    current(userId);

    const versionId = String(input.version_id || '');

    const successorId = String(input.successor_version_id || '');

    const notes = String(input.notes || '').trim();

    if (!versionId || !successorId || versionId === successorId) {
      throw new Error('Select a valid replacement version.');
    }

    if (input.confirmed !== true) {
      throw new Error('Confirm document supersession.');
    }

    if (!notes || notes.length > 5000) {
      throw new Error('Provide the reason and supporting legal reference.');
    }

    const findVersion = db.prepare(`
    SELECT
      v.id,
      v.document_id,
      v.review_status,
      v.extraction_status,
      v.verified_by,
      v.effective_from,
      v.effective_to,
      v.effective_to_open
    FROM tax_knowledge_versions v
    JOIN tax_knowledge_documents d
      ON d.id = v.document_id
    JOIN agent_knowledge_sources s
      ON s.id = d.source_id
    WHERE v.id = ?
      AND s.agent_id = 'appeul-accountant-odoo'
  `);

    const previous = findVersion.get(versionId);
    const successor = findVersion.get(successorId);

    if (!previous || !successor) {
      throw new Error('Document version not found.');
    }

    if (previous.verified_by !== userId) {
      throw new Error('Only the original reviewer can supersede this version.');
    }

    if (previous.review_status !== 'verified' || successor.review_status !== 'verified') {
      throw new Error('Both document versions must be verified.');
    }

    if (successor.extraction_status !== 'completed') {
      throw new Error('Replacement document extraction is incomplete.');
    }

    if (previous.document_id !== successor.document_id) {
      throw new Error('Select another version of the same document.');
    }

    if (
      !previous.effective_from ||
      !previous.effective_to ||
      !successor.effective_from ||
      previous.effective_to_open
    ) {
      throw new Error('Establish the previous effective period and replacement start date first.');
    }

    if (previous.effective_to >= successor.effective_from) {
      throw new Error('The document effective periods overlap. Review the dates first.');
    }

    const now = new Date().toISOString();

    db.exec('BEGIN IMMEDIATE');

    try {
      const updated = db
        .prepare(
          `
      UPDATE tax_knowledge_versions
      SET
        review_status = 'superseded',
        superseded_by_version_id = ?,
        superseded_at = ?
      WHERE id = ?
        AND review_status = 'verified'
        AND verified_by = ?
    `,
        )
        .run(successor.id, now, previous.id, userId);

      if (updated.changes !== 1) {
        throw new Error('Document status changed.');
      }

      db.prepare(
        `
      INSERT INTO tax_knowledge_reviews (
        id,
        version_id,
        user_id,
        decision,
        notes,
        created_at
      )
      VALUES (?, ?, ?, ?, ?, ?)
    `,
      ).run(
        randomUUID(),
        previous.id,
        userId,
        'superseded',
        [`Replacement version: ${successor.id}`, '', notes].join('\n'),
        now,
      );

      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }

    return {
      version_id: previous.id,
      successor_version_id: successor.id,
      status: 'superseded',
      superseded_at: now,
    };
  }
  return {
    reviewVersion,
    listReviews,
    updateEffectivePeriod,
    supersedeVersion,
  };
}

module.exports = {
  createKnowledgeReview,
};
