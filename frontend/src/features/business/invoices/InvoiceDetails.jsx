import React from 'react';

import { X, Pencil, Ban, ReceiptText } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';

import { formatAmount, formatQuantity } from '../sales/sales-utils.js';

import { invoiceReference, invoiceStatusLabel } from './invoice-utils.js';

import TransactionTotals from '../components/TransactionTotals.jsx';

export default function InvoiceDetails({ invoice, busy, onClose, onEdit, onCancel }) {
  const editable = invoice.status === 'draft' && invoice.invoice_type === 'invoice';

  const fields = [
    ['Invoice date', invoice.invoice_date],
    ['Due date', invoice.due_date],
    ['Currency', invoice.currency],
    ['Origin', invoice.origin_reference],
    ['Customer reference', invoice.customer_reference],
    ['TIN', invoice.customer_tin],
    ['Payment terms', `${invoice.payment_terms_days} days`],
  ];

  return (
    <aside className="min-w-0 space-y-3 rounded-md border bg-card p-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <ReceiptText size={17} />

          <h3 className="text-sm font-semibold">{invoiceReference(invoice)}</h3>
        </div>

        <Button size="icon" variant="ghost" title="Close details" onClick={onClose}>
          <X size={15} />
        </Button>
      </div>

      <Badge variant="outline">{invoiceStatusLabel(invoice.status)}</Badge>

      <div className="space-y-1 border-b pb-3">
        <h4 className="text-sm font-medium">{invoice.customer_name}</h4>

        <p className="break-words text-xs text-muted-foreground">
          {invoice.billing_address || 'No billing address'}
        </p>
      </div>

      <div className="space-y-2">
        {fields.map(([label, value]) => (
          <div key={label} className="flex justify-between gap-2 text-xs">
            <span className="text-muted-foreground">{label}</span>

            <span className="break-words text-right">{value || '—'}</span>
          </div>
        ))}
      </div>

      {editable && (
        <div className="flex gap-1 border-y py-2">
          <Button size="sm" variant="outline" disabled={busy} onClick={onEdit}>
            <Pencil size={14} />
            Edit
          </Button>

          <Button size="sm" variant="outline" disabled={busy} onClick={onCancel}>
            <Ban size={14} />
            Cancel invoice
          </Button>
        </div>
      )}

      <section className="space-y-2">
        <h4 className="text-xs font-semibold">Invoice lines</h4>

        {invoice.lines?.map((line) => (
          <div key={line.id} className="space-y-1 rounded-md border p-2 text-xs">
            <p className="font-medium">{line.service_name}</p>

            {line.description && (
              <p className="whitespace-pre-wrap break-words text-muted-foreground">
                {line.description}
              </p>
            )}

            <p className="text-muted-foreground">
              {formatQuantity(line.quantity_scaled)}
              {' × '}
              {formatAmount(line.unit_price_minor, invoice.currency)}
            </p>

            <p className="text-right font-medium">
              {formatAmount(line.total_minor, invoice.currency)}
            </p>
          </div>
        ))}
      </section>

      <TransactionTotals totals={invoice} currency={invoice.currency} />

      {invoice.notes && (
        <section className="space-y-1 border-t pt-3">
          <h4 className="text-xs font-semibold">Internal notes</h4>

          <p className="whitespace-pre-wrap break-words text-xs">{invoice.notes}</p>
        </section>
      )}
    </aside>
  );
}
