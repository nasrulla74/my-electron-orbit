import React from 'react';

import { X, Pencil, Send, CheckCircle2, Ban, ReceiptText } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';

import { formatAmount, formatQuantity, salesReference, salesStatusLabel } from './sales-utils.js';

import TransactionTotals from '../components/TransactionTotals.jsx';

export default function SalesDetails({ order, busy, onClose, onEdit, onAction, onCreateInvoice }) {
  const editable = ['draft', 'sent'].includes(order.status);

  return (
    <aside className="min-w-0 space-y-3 rounded-md border bg-card p-3">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold">{salesReference(order)}</h3>

        <Button size="icon" variant="ghost" title="Close details" onClick={onClose}>
          <X size={15} />
        </Button>
      </div>

      <Badge variant="outline">{salesStatusLabel(order.status)}</Badge>

      <div className="space-y-1 text-xs">
        <p className="font-medium">{order.customer_name}</p>

        <p className="text-muted-foreground">Date: {order.order_date}</p>

        <p className="text-muted-foreground">Payment terms: {order.payment_terms_days} days</p>
      </div>

      <div className="flex flex-wrap gap-1 border-y py-2">
        {editable && (
          <Button
            size="icon"
            variant="outline"
            title="Edit quotation"
            disabled={busy}
            onClick={onEdit}
          >
            <Pencil size={14} />
          </Button>
        )}

        {order.status === 'draft' && (
          <Button
            size="icon"
            variant="outline"
            title="Mark quotation as sent"
            disabled={busy}
            onClick={() => onAction('markSent')}
          >
            <Send size={14} />
          </Button>
        )}

        {order.status === 'confirmed' && (
          <section className="space-y-2 rounded-md border bg-muted/20 p-3">
            <div className="flex items-center gap-2">
              <ReceiptText size={16} />

              <h4 className="text-xs font-semibold">Customer invoice</h4>
            </div>

            {order.invoice ? (
              <div className="space-y-2 text-xs">
                <div className="flex justify-between gap-2">
                  <span className="text-muted-foreground">Reference</span>

                  <span className="font-medium">
                    {order.invoice.invoice_number || `Draft #${order.invoice.id}`}
                  </span>
                </div>

                <div className="flex justify-between">
                  <span className="text-muted-foreground">Status</span>

                  <Badge variant="outline" className="capitalize">
                    {order.invoice.status}
                  </Badge>
                </div>

                <div className="flex justify-between">
                  <span className="text-muted-foreground">Amount</span>

                  <span className="font-medium">
                    {formatAmount(order.invoice.total_minor, order.invoice.currency)}
                  </span>
                </div>
              </div>
            ) : (
              <Button size="sm" className="w-full" disabled={busy} onClick={onCreateInvoice}>
                <ReceiptText size={15} />
                Create invoice
              </Button>
            )}
          </section>
        )}

        {editable && (
          <Button size="sm" disabled={busy} onClick={() => onAction('confirm')}>
            <CheckCircle2 size={14} />
            Confirm
          </Button>
        )}

        {order.status !== 'cancelled' && (
          <Button
            size="icon"
            variant="outline"
            title="Cancel transaction"
            disabled={busy}
            onClick={() => onAction('cancel')}
          >
            <Ban size={14} />
          </Button>
        )}
      </div>

      <div className="space-y-2">
        <h4 className="text-xs font-semibold">Order lines</h4>

        {order.lines?.map((line) => (
          <div key={line.id} className="space-y-1 rounded-md border p-2 text-xs">
            <p className="font-medium">{line.service_name}</p>

            <p className="text-muted-foreground">
              {formatQuantity(line.quantity_scaled)}
              {' × '}
              {formatAmount(line.unit_price_minor, order.currency)}
            </p>

            <p className="text-right font-medium">
              {formatAmount(line.total_minor, order.currency)}
            </p>
          </div>
        ))}
      </div>

      <TransactionTotals totals={order} currency={order.currency} />
    </aside>
  );
}
