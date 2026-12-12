import React from 'react';
import { formatAmount } from '../sales/sales-utils.js';

export default function TransactionTotals({ totals = {}, currency = 'MVR' }) {
  const fields = [
    ['Subtotal', totals.subtotal_minor],
    ['Discount', totals.discount_minor],
    ['Untaxed amount', totals.untaxed_minor],
    ['Tax', totals.tax_minor],
  ];

  return (
    <div className="ml-auto w-full max-w-sm space-y-2 rounded-md border bg-card p-3">
      {fields.map(([label, value]) => (
        <div key={label} className="flex justify-between gap-3 text-xs">
          <span className="text-muted-foreground">{label}</span>

          <span>{formatAmount(value, currency)}</span>
        </div>
      ))}

      <div className="flex justify-between gap-3 border-t pt-3 text-sm font-semibold">
        <span>Total</span>

        <span>{formatAmount(totals.total_minor, currency)}</span>
      </div>
    </div>
  );
}
