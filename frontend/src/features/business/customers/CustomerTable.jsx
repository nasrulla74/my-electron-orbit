import React from 'react';
import { Building2, UserRound } from 'lucide-react';
import { Badge } from '@/components/ui/badge';

export default function CustomerTable({ customers, selectedId, onSelect }) {
  return (
    <div className="overflow-auto rounded-md border bg-card">
      <table className="w-full text-left text-xs">
        <thead className="border-b bg-muted/40">
          <tr>
            {['Reference', 'Customer', 'Email', 'Phone', 'Currency', 'Status'].map((heading) => (
              <th key={heading} className="whitespace-nowrap px-3 py-2 font-medium">
                {heading}
              </th>
            ))}
          </tr>
        </thead>

        <tbody>
          {customers.map((customer) => {
            const Icon = customer.customer_type === 'company' ? Building2 : UserRound;

            return (
              <tr
                key={customer.id}
                onClick={() => onSelect(customer)}
                className={`cursor-pointer border-b transition-colors hover:bg-muted/50 ${
                  selectedId === customer.id ? 'bg-muted' : ''
                }`}
              >
                <td className="whitespace-nowrap px-3 py-2 text-muted-foreground">
                  {customer.customer_number}
                </td>

                <td className="px-3 py-2">
                  <div className="flex items-center gap-2">
                    <Icon size={15} className="shrink-0 text-muted-foreground" />

                    <span className="font-medium">{customer.name}</span>
                  </div>
                </td>

                <td className="px-3 py-2">{customer.email || '—'}</td>

                <td className="whitespace-nowrap px-3 py-2">
                  {customer.phone || customer.mobile || '—'}
                </td>

                <td className="px-3 py-2">{customer.currency}</td>

                <td className="px-3 py-2">
                  <Badge variant="outline" className="capitalize">
                    {customer.status}
                  </Badge>
                </td>
              </tr>
            );
          })}

          {customers.length === 0 && (
            <tr>
              <td colSpan={6} className="px-3 py-12 text-center text-muted-foreground">
                No customers found.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
