const { optionalDate } = require('../documents/document-validation.cjs');

const { safeInteger } = require('../calculations/money.cjs');

function text(value, max = 250) {
  const result = String(value ?? '').trim();

  if (result.length > max) {
    throw new Error(`Maximum length is ${max} characters.`);
  }

  return result || null;
}

function validId(value, label) {
  const id = Number(value);

  if (!Number.isSafeInteger(id) || id <= 0) {
    throw new Error(`Invalid ${label}.`);
  }

  return id;
}

function today() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Indian/Maldives',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());

  const get = (type) => parts.find((part) => part.type === type).value;

  return `${get('year')}-${get('month')}-${get('day')}`;
}

function validateOrder(input = {}) {
  const currency = input.currency || 'MVR';

  if (!['MVR', 'USD'].includes(currency)) {
    throw new Error('Invalid currency.');
  }

  const orderDate = optionalDate(input.order_date || today(), 'order date');

  const validityDate = optionalDate(input.validity_date, 'validity date');

  if (validityDate && validityDate < orderDate) {
    throw new Error('Validity date cannot be earlier than the order date.');
  }

  return {
    customer_id: validId(input.customer_id, 'customer ID'),
    order_date: orderDate,
    validity_date: validityDate,
    currency,
    customer_reference: text(input.customer_reference),

    payment_terms_days: safeInteger(
      Number(input.payment_terms_days ?? 0),
      'payment terms',
      0,
      3650,
    ),

    terms_conditions: text(input.terms_conditions, 10000),
    notes: text(input.notes, 10000),
  };
}

function validateLine(input = {}) {
  const serviceId =
    input.service_id === null || input.service_id === undefined || input.service_id === ''
      ? null
      : validId(input.service_id, 'service ID');

  return {
    service_id: serviceId,

    service_code: text(input.service_code, 50),
    service_name: text(input.service_name, 200),
    description: text(input.description, 5000),

    unit_of_measure: text(input.unit_of_measure, 50) || 'Unit',

    quantity_scaled: safeInteger(input.quantity_scaled ?? 1000, 'quantity', 1),

    unit_price_minor:
      input.unit_price_minor === null || input.unit_price_minor === undefined
        ? null
        : safeInteger(input.unit_price_minor, 'unit price'),

    discount_bps: safeInteger(input.discount_bps ?? 0, 'discount', 0, 10000),

    tax_bps: safeInteger(input.tax_bps ?? 0, 'tax rate', 0, 10000),
  };
}

module.exports = {
  validateOrder,
  validateLine,
  validId,
  today,
};
