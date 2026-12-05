const { createJournalRepository } = require('./journal-repository.cjs');

const { optionalDate } = require('../documents/document-validation.cjs');

function createJournalSequence(db) {
  const journals = createJournalRepository(db);

  const documentTypes = {
    invoice: 'INV',
    credit_note: 'CN',
    payment: 'PAY',
    journal_entry: 'JE',
  };

  function validate(companyId, journalId, type, year) {
    if (!Object.hasOwn(documentTypes, type)) {
      throw new Error('Invalid document type.');
    }

    if (!Number.isSafeInteger(year) || year < 1900 || year > 9999) {
      throw new Error('Invalid sequence year.');
    }

    const journal = journals.get(companyId, journalId);

    if (!journal || journal.status !== 'active') {
      throw new Error('Active journal not found.');
    }

    if (['invoice', 'credit_note'].includes(type) && journal.journal_type !== 'sale') {
      throw new Error('Select a sales journal.');
    }

    if (type === 'payment' && !['bank', 'cash'].includes(journal.journal_type)) {
      throw new Error('Select a bank or cash journal.');
    }

    return journal;
  }

  function getLastNumber(companyId, journalId, type, year) {
    validate(companyId, journalId, type, year);

    const row = db
      .prepare(
        `
      SELECT last_number
      FROM business_journal_sequences
      WHERE company_id = ?
      AND journal_id = ?
      AND document_type = ?
      AND sequence_year = ?
    `,
      )
      .get(companyId, journalId, type, year);

    return row?.last_number ?? 0;
  }

  function setNextNumber(companyId, journalId, type, year, nextNumber) {
    validate(companyId, journalId, type, year);

    if (!Number.isSafeInteger(nextNumber) || nextNumber < 1 || nextNumber > 999999999) {
      throw new Error('Invalid next sequence number.');
    }

    const result = db
      .prepare(
        `
      INSERT INTO business_journal_sequences (
        company_id,
        journal_id,
        document_type,
        sequence_year,
        last_number
      )
      VALUES (?, ?, ?, ?, ?)

      ON CONFLICT (
        company_id,
        journal_id,
        document_type,
        sequence_year
      )

      DO UPDATE SET
        last_number = excluded.last_number

      WHERE excluded.last_number >= last_number

      RETURNING last_number
    `,
      )
      .get(companyId, journalId, type, year, nextNumber - 1);

    if (!result) {
      throw new Error('Cannot reduce an existing sequence number.');
    }

    return {
      year,
      next_number: result.last_number + 1,
    };
  }

  function next(companyId, journalId, type, documentDate) {
    const date = optionalDate(documentDate, 'document date');

    if (!date) {
      throw new Error('Document date is required.');
    }

    const year = Number(date.slice(0, 4));

    const journal = validate(companyId, journalId, type, year);

    const row = db
      .prepare(
        `
      INSERT INTO business_journal_sequences (
        company_id,
        journal_id,
        document_type,
        sequence_year,
        last_number
      )
      VALUES (?, ?, ?, ?, 1)

      ON CONFLICT (
        company_id,
        journal_id,
        document_type,
        sequence_year
      )

      DO UPDATE SET
        last_number = last_number + 1

      WHERE last_number < 999999999

      RETURNING last_number
    `,
      )
      .get(companyId, journalId, type, year);

    if (!row) {
      throw new Error('Journal sequence limit reached.');
    }

    const prefix = journal.invoice_prefix || journal.code;

    const number = String(row.last_number).padStart(5, '0');

    return `${prefix}/${documentTypes[type]}/${year}/${number}`;
  }

  return {
    getLastNumber,
    setNextNumber,
    next,
  };
}

module.exports = {
  createJournalSequence,
};
