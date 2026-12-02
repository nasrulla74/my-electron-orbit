const { parse, missing } = require('../invoices/review-text.cjs');

function createWorkflowReview({ current, exclusive, update, job }) {
  return async function saveWorkflowReview(user, input) {
    current(user);

    return exclusive(user, input.id, async (row) => {
      if (!row.workflow_id || !row.workflow_snapshot) {
        throw new Error('Workflow document not found.');
      }

      if (row.state !== 'scanned') {
        throw new Error('This document can no longer be edited.');
      }

      if (!row.data.workflow_extraction) {
        throw new Error('Complete AI extraction first.');
      }

      if (
        typeof input.review_text !== 'string' ||
        !input.review_text.trim() ||
        input.review_text.length > 100000
      ) {
        throw new Error('Enter valid review text.');
      }

      const snapshot = JSON.parse(row.workflow_snapshot);

      let review = input.review_text.trim();

      parse(review, true, true);

      const journalLine = `Journal: #${snapshot.journal_id}`;

      if (/^Journal\s*:/im.test(review)) {
        review = review.replace(/^Journal\s*:.*$/im, journalLine);
      } else {
        review += '\n' + journalLine;
      }

      const requiredFields = missing(review);

      row.data.review_text = review;
      row.data.missing = requiredFields;
      row.data.simple_plan = null;

      row.data.workflow_review = {
        reviewed_at: new Date().toISOString(),
        complete: requiredFields.length === 0,
      };

      update(row, 'scanned', requiredFields.length ? 'Review incomplete' : 'Review saved', '');

      return job(user, row.id);
    });
  };
}

module.exports = {
  createWorkflowReview,
};
