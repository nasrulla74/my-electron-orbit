const definitions = Object.freeze({
  customer: 'CUST',
  quotation: 'QT',
  sale: 'SO',
  invoice: 'INV',
  credit_note: 'CN',
  payment: 'PAY',
  journal_entry: 'JE',
});

function createSequenceRepository(db) {
  function next(companyId, type) {
    if (!Object.hasOwn(definitions, type)) {
      throw new Error('Invalid sequence type.');
    }

    const prefix = definitions[type];

    const year =
      type === 'customer'
        ? 0
        : Number(
            new Intl.DateTimeFormat('en', {
              year: 'numeric',
              timeZone: 'Indian/Maldives',
            }).format(new Date()),
          );

    const row = db
      .prepare(
        `
      INSERT INTO business_sequences (
        company_id,
        document_type,
        sequence_year,
        last_number
      )
      VALUES (?, ?, ?, 1)
      ON CONFLICT (
        company_id,
        document_type,
        sequence_year
      )
      DO UPDATE SET
        last_number = last_number + 1
      RETURNING last_number
    `,
      )
      .get(companyId, type, year);

    const number = String(row.last_number).padStart(5, '0');

    return year ? `${prefix}-${year}-${number}` : `${prefix}-${number}`;
  }

  return { next };
}

module.exports = {
  createSequenceRepository,
};
