export function invoiceReference(invoice) {
  return invoice.invoice_number || `Draft #${invoice.id}`;
}

export function invoiceStatusLabel(status) {
  const labels = {
    draft: 'Draft',
    posted: 'Posted',
    cancelled: 'Cancelled',
  };

  return labels[status] || status;
}

export function calculateDueDate(invoiceDate, paymentTerms) {
  if (!invoiceDate) return '';

  const days = Number(paymentTerms);

  if (!Number.isInteger(days) || days < 0 || days > 3650) {
    return '';
  }

  const date = new Date(`${invoiceDate}T00:00:00Z`);

  if (Number.isNaN(date.getTime())) return '';

  date.setUTCDate(date.getUTCDate() + days);

  return date.toISOString().slice(0, 10);
}

export const invoiceStatuses = [
  { value: 'all', label: 'All invoices' },
  { value: 'draft', label: 'Draft' },
  { value: 'posted', label: 'Posted' },
  { value: 'cancelled', label: 'Cancelled' },
];
