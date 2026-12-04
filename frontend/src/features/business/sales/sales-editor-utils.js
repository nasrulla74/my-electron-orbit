export function parseDecimal(value, places, label) {
  const text = String(value ?? '').trim();

  if (!/^\d+(\.\d+)?$/.test(text)) {
    throw new Error(`Enter a valid ${label}.`);
  }

  const [whole, fraction = ''] = text.split('.');

  if (fraction.length > places) {
    throw new Error(`${label} supports up to ${places} decimal places.`);
  }

  const result =
    BigInt(whole) * 10n ** BigInt(places) + BigInt(fraction.padEnd(places, '0') || '0');

  if (result > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new Error(`${label} is too large.`);
  }

  return Number(result);
}

export function newSalesLine() {
  return {
    key: crypto.randomUUID(),
    service_id: '',
    service_name: '',
    description: '',
    unit_of_measure: 'Unit',
    quantity: '1',
    unit_price: '',
    discount: '0',
    tax: '0',
  };
}

export function existingSalesLine(line) {
  return {
    ...line,
    key: crypto.randomUUID(),
    service_id: line.service_id ?? '',
    quantity: String(line.quantity_scaled / 1000),
    unit_price: (line.unit_price_minor / 100).toFixed(2),
    discount: String(line.discount_bps / 100),
    tax: String(line.tax_bps / 100),
  };
}

export function prepareSalesLines(lines) {
  if (!lines.length) {
    throw new Error('Add at least one sales line.');
  }

  return lines.map((line) => ({
    id: line.id,
    service_id: line.service_id ? Number(line.service_id) : null,

    service_name: line.service_name,
    description: line.description,
    unit_of_measure: line.unit_of_measure,

    quantity_scaled: parseDecimal(line.quantity, 3, 'quantity'),

    unit_price_minor: parseDecimal(line.unit_price, 2, 'unit price'),

    discount_bps: parseDecimal(line.discount || '0', 2, 'discount'),

    tax_bps: parseDecimal(line.tax || '0', 2, 'tax rate'),
  }));
}
