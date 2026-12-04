import React from 'react';

import { Badge } from '@/components/ui/badge';

import { formatAmount } from '../sales/sales-utils.js';

import { invoiceReference, invoiceStatusLabel } from './invoice-utils.js';

export default function InvoiceTable({ invoices, selectedId, onSelect }) {
  return (
    <div className="overflow-auto rounded-md border bg-card">
      <table className="w-full text-left text-xs">
        <thead className="border-b bg-muted/40">
          <tr>
            {['Reference', 'Customer', 'Invoice date', 'Due date', 'Origin', 'Total', 'Status'].map(
              (heading) => (
                <th key={heading} className="whitespace-nowrap px-3 py-2 font-medium">
                  {heading}
                </th>
              ),
            )}
          </tr>
        </thead>

        <tbody>
          {invoices.map((invoice) => (
            <tr
              key={invoice.id}
              onClick={() => onSelect(invoice)}
              className={`cursor-pointer border-b hover:bg-muted/50 ${
                selectedId === invoice.id ? 'bg-muted' : ''
              }`}
            >
              <td className="whitespace-nowrap px-3 py-2 font-medium">
                {invoiceReference(invoice)}
              </td>

              <td className="px-3 py-2">{invoice.customer_name}</td>

              <td className="whitespace-nowrap px-3 py-2">{invoice.invoice_date}</td>

              <td className="whitespace-nowrap px-3 py-2">{invoice.due_date}</td>

              <td className="whitespace-nowrap px-3 py-2">{invoice.origin_reference || '—'}</td>

              <td className="whitespace-nowrap px-3 py-2 font-medium">
                {formatAmount(invoice.total_minor, invoice.currency)}
              </td>

              <td className="px-3 py-2">
                <Badge variant="outline">{invoiceStatusLabel(invoice.status)}</Badge>
              </td>
            </tr>
          ))}

          {!invoices.length && (
            <tr>
              <td colSpan={7} className="p-10 text-center text-muted-foreground">
                No customer invoices found.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
