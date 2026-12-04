const { test } = require('node:test');
const assert = require('node:assert/strict');

const { parseMoney, parseQuantity, parsePercentage } = require('../calculations/money.cjs');

const {
  calculateLine,
  calculateTransaction,
} = require('../calculations/transaction-calculator.cjs');

test('Decimal values convert to exact integer units', () => {
  assert.equal(parseMoney('5500.00'), 550000);
  assert.equal(parseMoney('16.25'), 1625);
  assert.equal(parseMoney('0.01'), 1);

  assert.equal(parseQuantity('1'), 1000);
  assert.equal(parseQuantity('2.500'), 2500);

  assert.equal(parsePercentage('5'), 500);
  assert.equal(parsePercentage('8.25'), 825);

  assert.throws(() => parseMoney('1.999'));
  assert.throws(() => parseQuantity('0'));
  assert.throws(() => parsePercentage('101'));
});

test('Calculate standard sales line', () => {
  const line = calculateLine({
    quantity_scaled: 1000,
    unit_price_minor: 550000,
    discount_bps: 0,
    tax_bps: 0,
  });

  assert.equal(line.subtotal_minor, 550000);
  assert.equal(line.discount_minor, 0);
  assert.equal(line.tax_minor, 0);
  assert.equal(line.total_minor, 550000);
});

test('Calculate discount and tax', () => {
  const line = calculateLine({
    quantity_scaled: 2000,
    unit_price_minor: 550000,
    discount_bps: 500,
    tax_bps: 800,
  });

  assert.equal(line.subtotal_minor, 1100000);
  assert.equal(line.discount_minor, 55000);
  assert.equal(line.untaxed_minor, 1045000);
  assert.equal(line.tax_minor, 83600);
  assert.equal(line.total_minor, 1128600);
});

test('Calculate fractional quantity and rounding', () => {
  const line = calculateLine({
    quantity_scaled: 2500,
    unit_price_minor: 199,
  });

  assert.equal(line.total_minor, 498);
});

test('Calculate multiple transaction lines', () => {
  const transaction = calculateTransaction([
    {
      service_name: 'Basic accounting and payroll',
      quantity_scaled: 1000,
      unit_price_minor: 550000,
    },
    {
      service_name: 'Bank account reconciliation',
      quantity_scaled: 2000,
      unit_price_minor: 350000,
    },
    {
      service_name: 'Additional company service',
      quantity_scaled: 1000,
      unit_price_minor: 400000,
    },
  ]);

  assert.equal(transaction.lines.length, 3);
  assert.equal(transaction.totals.subtotal_minor, 1650000);
  assert.equal(transaction.totals.total_minor, 1650000);
});

test('Reject invalid transaction amounts', () => {
  assert.throws(() => {
    calculateLine({
      quantity_scaled: 0,
      unit_price_minor: 550000,
    });
  });

  assert.throws(() => {
    calculateLine({
      unit_price_minor: -100,
    });
  });

  assert.throws(() => {
    calculateLine({
      unit_price_minor: 100000,
      discount_bps: 11000,
    });
  });

  assert.throws(() => {
    calculateLine({
      unit_price_minor: Number.MAX_SAFE_INTEGER,
      quantity_scaled: 2000,
    });
  });

  assert.throws(() => {
    calculateTransaction([]);
  });
});
