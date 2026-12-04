export function formatAmount(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return '—';
  }

  return value.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 8,
  });
}

export const paymentStates = {
  not_paid: 'Not paid',
  in_payment: 'In payment',
  paid: 'Paid',
  partial: 'Partially paid',
  reversed: 'Reversed',
  blocked: 'Blocked',
  invoicing_legacy: 'Legacy',
};

export function getPaymentTone(state) {
  switch (state) {
    case 'paid':
      return 'success';

    case 'partial':
    case 'in_payment':
      return 'warning';

    default:
      return 'neutral';
  }
}
