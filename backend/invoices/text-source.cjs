const { randomUUID, createHash } = require('node:crypto');

const { suggest } = require('./ocr.cjs');
const { normalize, missing } = require('./review-text.cjs');

function createTextSource({ db, current, job, resolveWorkflow }) {
  return function textSource(user, input) {
    current(user);

    const workflow = resolveWorkflow(user, input);

    if (
      typeof input.text !== 'string' ||
      input.text.length > 100000 ||
      input.text.trim().length < 10
    ) {
      throw new Error('Paste document text between 10 and 100,000 characters.');
    }

    const raw = input.text.replace(/\r\n?/g, '\n').trim().normalize('NFC');

    const review = normalize(raw, true);
    const suggestion = suggest(raw);

    const reference = suggestion.reference || new Date().toISOString().slice(0, 19);

    const name = 'Text · ' + reference.slice(0, 100);
    const id = randomUUID();

    const kind = workflow?.kind || (input.kind === 'in_invoice' ? 'in_invoice' : 'out_invoice');

    const data = {
      source_type: 'text',
      source_kind: kind,
      raw,
      review_text: review,
      suggestion,
      missing: missing(review),
    };

    db.prepare(
      `
            INSERT INTO invoice_imports (
                id,
                user_id,
                filename,
                image_hash,
                extension,
                state,
                step,
                data,
                created_at,
                workflow_id,
                workflow_snapshot
            )
            VALUES (
                ?, ?, ?, ?,
                'txt',
                'scanned',
                'Text ready for review',
                ?, ?, ?, ?
            )
        `,
    ).run(
      id,
      user,
      name,
      createHash('sha256')
        .update('text\0' + raw)
        .digest('hex'),
      JSON.stringify(data),
      new Date().toISOString(),
      workflow?.id ?? null,
      workflow?.snapshot ?? null,
    );

    return job(user, id);
  };
}

module.exports = {
  createTextSource,
};
