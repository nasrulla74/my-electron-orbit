const { safeInteger, toSafeNumber, roundDivide } = require('./money.cjs');

const totalFields = [
  'subtotal_minor',
  'discount_minor',
  'untaxed_minor',
  'tax_minor',
  'total_minor',
];

function calculateLine(input = {}) {
  const quantity = safeInteger(input.quantity_scaled ?? 1000, 'quantity', 1);

  const unitPrice = safeInteger(input.unit_price_minor, 'unit price');

  const discountRate = safeInteger(input.discount_bps ?? 0, 'discount rate', 0, 10000);

  const taxRate = safeInteger(input.tax_bps ?? 0, 'tax rate', 0, 10000);

  // Quantity is stored with three decimal places.

  const subtotal = roundDivide(BigInt(quantity) * BigInt(unitPrice), 1000n);

  // Percentage rates are stored in basis points.

  const discount = roundDivide(subtotal * BigInt(discountRate), 10000n);

  const untaxed = subtotal - discount;

  const tax = roundDivide(untaxed * BigInt(taxRate), 10000n);

  const total = untaxed + tax;

  return {
    quantity_scaled: quantity,
    unit_price_minor: unitPrice,
    discount_bps: discountRate,
    tax_bps: taxRate,

    subtotal_minor: toSafeNumber(subtotal),
    discount_minor: toSafeNumber(discount),
    untaxed_minor: toSafeNumber(untaxed),
    tax_minor: toSafeNumber(tax),
    total_minor: toSafeNumber(total),
  };
}

function calculateTransaction(inputLines = []) {
  if (!Array.isArray(inputLines)) {
    throw new Error('Invalid transaction lines.');
  }

  if (inputLines.length === 0) {
    throw new Error('Add at least one transaction line.');
  }

  if (inputLines.length > 1000) {
    throw new Error('A transaction cannot exceed 1000 lines.');
  }

  const totals = Object.fromEntries(totalFields.map((field) => [field, 0n]));

  const lines = inputLines.map((line) => {
    const calculated = {
      ...line,
      ...calculateLine(line),
    };

    for (const field of totalFields) {
      totals[field] += BigInt(calculated[field]);
    }

    return calculated;
  });

  return {
    lines,

    totals: Object.fromEntries(totalFields.map((field) => [field, toSafeNumber(totals[field])])),
  };
}

module.exports = {
  calculateLine,
  calculateTransaction,
};
