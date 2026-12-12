export function formatPrice(amount, currency = 'MVR') {
  if (amount === null || amount === undefined) {
    return '—';
  }

  return new Intl.NumberFormat('en', {
    style: 'currency',
    currency,
  }).format(amount / 100);
}

export function toMinorUnits(value) {
  const text = String(value ?? '').trim();

  if (!text) return null;

  if (!/^\d+(\.\d{1,2})?$/.test(text)) {
    throw new Error('Enter a valid price with up to two decimal places.');
  }

  const [whole, fraction = ''] = text.split('.');

  const amount = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));

  if (amount > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new Error('Price is too large.');
  }

  return Number(amount);
}

export function fromMinorUnits(value) {
  return value === null || value === undefined ? '' : (value / 100).toFixed(2);
}

export function billingLabel(service) {
  if (service.billing_type === 'one_time') {
    return 'One-time';
  }

  const labels = {
    monthly: 'Monthly',
    quarterly: 'Quarterly',
    semiannual: 'Semiannual',
    annual: 'Annual',
  };

  return labels[service.billing_interval] || 'Recurring';
}
