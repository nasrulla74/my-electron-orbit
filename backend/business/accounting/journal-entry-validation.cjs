const { safeInteger, toSafeNumber } = require('../calculations/money.cjs');

const { optionalDate } = require('../documents/document-validation.cjs');

const { validId } = require('../sales/sales-validation.cjs');

function validateEntry(input = {}) {
  const entryDate = optionalDate(input.entry_date, 'entry date');

  if (!entryDate) {
    throw new Error('Entry date is required.');
  }

  const sourceType = input.source_type || 'manual';

  if (!['invoice', 'credit_note', 'payment', 'manual', 'bank'].includes(sourceType)) {
    throw new Error('Invalid journal entry source.');
  }

  const currency = input.currency || 'MVR';

  if (currency !== 'MVR') {
    throw new Error('Foreign currency posting requires exchange rate support.');
  }

  const sourceId = input.source_id == null ? null : validId(input.source_id, 'source ID');

  if (sourceType !== 'manual' && sourceId === null) {
    throw new Error('Source ID is required.');
  }

  return {
    journal_id: validId(input.journal_id, 'journal ID'),

    entry_date: entryDate,
    source_type: sourceType,
    source_id: sourceId,
    currency,

    reference:
      String(input.reference ?? '')
        .trim()
        .slice(0, 250) || null,

    description:
      String(input.description ?? '')
        .trim()
        .slice(0, 5000) || null,
  };
}

function validateEntryLines(inputLines) {
  if (!Array.isArray(inputLines) || inputLines.length < 2 || inputLines.length > 1000) {
    throw new Error('A journal entry must contain between 2 and 1000 lines.');
  }

  let totalDebit = 0n;
  let totalCredit = 0n;

  const lines = inputLines.map((input) => {
    const debit = safeInteger(input.debit_minor ?? 0, 'debit');

    const credit = safeInteger(input.credit_minor ?? 0, 'credit');

    if ((debit > 0 && credit > 0) || (debit === 0 && credit === 0)) {
      throw new Error('Each journal line must contain either a debit or a credit.');
    }

    totalDebit += BigInt(debit);
    totalCredit += BigInt(credit);

    return {
      account_id: validId(input.account_id, 'account ID'),

      customer_id: input.customer_id == null ? null : validId(input.customer_id, 'customer ID'),

      description:
        String(input.description ?? '')
          .trim()
          .slice(0, 5000) || null,

      debit_minor: debit,
      credit_minor: credit,
      currency: 'MVR',

      amount_currency_minor: debit - credit,

      maturity_date: optionalDate(input.maturity_date, 'maturity date'),
    };
  });

  if (totalDebit !== totalCredit) {
    throw new Error('Journal entry is not balanced.');
  }

  return {
    lines,
    total_debit_minor: toSafeNumber(totalDebit),
    total_credit_minor: toSafeNumber(totalCredit),
  };
}

module.exports = {
  validateEntry,
  validateEntryLines,
};
