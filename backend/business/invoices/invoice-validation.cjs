const { optionalDate } = require('../documents/document-validation.cjs');

const { safeInteger } = require('../calculations/money.cjs');

const { validId, today } = require('../sales/sales-validation.cjs');

function text(value, max = 250) {
  const result = String(value ?? '').trim();

  if (result.length > max) {
    throw new Error(`Maximum length is ${max} characters.`);
  }

  return result || null;
}

function calculateDueDate(invoiceDate, paymentTerms) {
  const date = new Date(`${invoiceDate}T00:00:00Z`);

  date.setUTCDate(date.getUTCDate() + paymentTerms);

  return date.toISOString().slice(0, 10);
}

function validateInvoice(input = {}) {
  const currency = input.currency || 'MVR';

  if (!['MVR', 'USD'].includes(currency)) {
    throw new Error('Invalid currency.');
  }

  const invoiceDate = optionalDate(input.invoice_date || today(), 'invoice date');

  const paymentTerms = safeInteger(Number(input.payment_terms_days ?? 0), 'payment terms', 0, 3650);

  const dueDate =
    optionalDate(input.due_date, 'due date') || calculateDueDate(invoiceDate, paymentTerms);

  if (dueDate < invoiceDate) {
    throw new Error('Due date cannot be earlier than invoice date.');
  }

  return {
    customer_id: validId(input.customer_id, 'customer ID'),

    invoice_date: invoiceDate,
    due_date: dueDate,
    currency,

    payment_terms_days: paymentTerms,

    customer_reference: text(input.customer_reference),
    origin_reference: text(input.origin_reference),
    terms_conditions: text(input.terms_conditions, 10000),
    notes: text(input.notes, 10000),
  };
}

module.exports = {
  validateInvoice,
  calculateDueDate,
};
