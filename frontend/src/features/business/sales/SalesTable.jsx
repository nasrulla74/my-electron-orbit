import React from 'react';
import { Badge } from '@/components/ui/badge';

import { formatAmount, salesReference, salesStatusLabel } from './sales-utils.js';

export default function SalesTable({ orders, selectedId, onSelect }) {
  return (
    <div className="overflow-auto rounded-md border bg-card">
      <table className="w-full text-left text-xs">
        <thead className="border-b bg-muted/40">
          <tr>
            {['Reference', 'Customer', 'Date', 'Currency', 'Total', 'Status'].map((label) => (
              <th key={label} className="whitespace-nowrap px-3 py-2 font-medium">
                {label}
              </th>
            ))}
          </tr>
        </thead>

        <tbody>
          {orders.map((order) => (
            <tr
              key={order.id}
              onClick={() => onSelect(order)}
              className={`cursor-pointer border-b hover:bg-muted/50 ${
                selectedId === order.id ? 'bg-muted' : ''
              }`}
            >
              <td className="whitespace-nowrap px-3 py-2 font-medium">{salesReference(order)}</td>

              <td className="px-3 py-2">{order.customer_name}</td>

              <td className="whitespace-nowrap px-3 py-2">{order.order_date}</td>

              <td className="px-3 py-2">{order.currency}</td>

              <td className="whitespace-nowrap px-3 py-2 font-medium">
                {formatAmount(order.total_minor, order.currency)}
              </td>

              <td className="px-3 py-2">
                <Badge variant="outline">{salesStatusLabel(order.status)}</Badge>
              </td>
            </tr>
          ))}

          {!orders.length && (
            <tr>
              <td colSpan={6} className="p-10 text-center text-muted-foreground">
                No quotations or sales orders found.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
