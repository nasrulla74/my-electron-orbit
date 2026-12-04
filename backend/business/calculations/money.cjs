const MAX_SAFE = BigInt(Number.MAX_SAFE_INTEGER);

function safeInteger(value, label, min = 0, max = Number.MAX_SAFE_INTEGER) {
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new Error(`Invalid ${label}.`);
  }

  return value;
}

function toSafeNumber(value) {
  if (value > MAX_SAFE || value < -MAX_SAFE) {
    throw new Error('Calculated amount exceeds the supported range.');
  }

  return Number(value);
}

function roundDivide(numerator, denominator) {
  if (
    typeof numerator !== 'bigint' ||
    typeof denominator !== 'bigint' ||
    numerator < 0n ||
    denominator <= 0n
  ) {
    throw new Error('Invalid rounding calculation.');
  }

  return (numerator + denominator / 2n) / denominator;
}

function parseScaledDecimal(value, decimalPlaces, label = 'amount') {
  const text = String(value ?? '').trim();

  if (!/^\d+(\.\d+)?$/.test(text)) {
    throw new Error(`Invalid ${label}.`);
  }

  const [whole, fraction = ''] = text.split('.');

  if (fraction.length > decimalPlaces) {
    throw new Error(`${label} supports up to ${decimalPlaces} decimal places.`);
  }

  const scale = 10n ** BigInt(decimalPlaces);

  const result = BigInt(whole) * scale + BigInt(fraction.padEnd(decimalPlaces, '0') || '0');

  return toSafeNumber(result);
}

function parseMoney(value) {
  return parseScaledDecimal(value, 2, 'price');
}

function parseQuantity(value) {
  const quantity = parseScaledDecimal(value, 3, 'quantity');

  return safeInteger(quantity, 'quantity', 1);
}

function parsePercentage(value) {
  const percentage = parseScaledDecimal(value, 2, 'percentage');

  return safeInteger(percentage, 'percentage', 0, 10000);
}

module.exports = {
  safeInteger,
  toSafeNumber,
  roundDivide,
  parseScaledDecimal,
  parseMoney,
  parseQuantity,
  parsePercentage,
};
