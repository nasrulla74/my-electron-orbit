export function formatAmount(value, currency = 'MVR') {
  return new Intl.NumberFormat('en', {
    style: 'currency',
    currency,
  }).format((value ?? 0) / 100);
}

export function formatQuantity(value) {
  return new Intl.NumberFormat('en', {
    maximumFractionDigits: 3,
  }).format((value ?? 0) / 1000);
}

export function formatPercentage(value) {
  return `${(value ?? 0) / 100}%`;
}

export function salesStatusLabel(status) {
  const labels = {
    draft: 'Draft quotation',
    sent: 'Quotation sent',
    confirmed: 'Sales order',
    cancelled: 'Cancelled',
  };

  return labels[status] || status;
}

export function salesReference(order) {
  return order.order_number || order.quotation_number;
}

export function today() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Indian/Maldives',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());

  const get = (type) => parts.find((part) => part.type === type).value;

  return `${get('year')}-${get('month')}-${get('day')}`;
}

export const salesStatuses = [
  { value: 'all', label: 'All transactions' },
  { value: 'draft', label: 'Draft quotations' },
  { value: 'sent', label: 'Sent quotations' },
  { value: 'confirmed', label: 'Sales orders' },
  { value: 'cancelled', label: 'Cancelled' },
];
