import React from 'react';

import { Package, BriefcaseBusiness } from 'lucide-react';
import { Badge } from '@/components/ui/badge';

import { formatPrice, billingLabel } from './service-utils.js';

export default function ServiceTable({ services, selectedId, onSelect }) {
  return (
    <div className="overflow-auto rounded-md border bg-card">
      <table className="w-full text-left text-xs">
        <thead className="border-b bg-muted/40">
          <tr>
            {['Code', 'Product / Service', 'Category', 'Billing', 'MVR', 'USD', 'Status'].map(
              (label) => (
                <th key={label} className="whitespace-nowrap px-3 py-2 font-medium">
                  {label}
                </th>
              ),
            )}
          </tr>
        </thead>

        <tbody>
          {services.map((service) => {
            const Icon = service.item_type === 'product' ? Package : BriefcaseBusiness;

            return (
              <tr
                key={service.id}
                onClick={() => onSelect(service)}
                className={`cursor-pointer border-b hover:bg-muted/50 ${
                  selectedId === service.id ? 'bg-muted' : ''
                }`}
              >
                <td className="whitespace-nowrap px-3 py-2">{service.code}</td>

                <td className="px-3 py-2">
                  <div className="flex items-center gap-2">
                    <Icon size={15} className="shrink-0" />

                    <span className="font-medium">{service.name}</span>
                  </div>
                </td>

                <td className="px-3 py-2">{service.category_name || '—'}</td>

                <td className="whitespace-nowrap px-3 py-2">{billingLabel(service)}</td>

                <td className="whitespace-nowrap px-3 py-2">
                  {formatPrice(service.mvr_price_minor)}
                </td>

                <td className="whitespace-nowrap px-3 py-2">
                  {formatPrice(service.usd_price_minor, 'USD')}
                </td>

                <td className="px-3 py-2">
                  <Badge variant="outline" className="capitalize">
                    {service.status}
                  </Badge>
                </td>
              </tr>
            );
          })}

          {!services.length && (
            <tr>
              <td colSpan={7} className="p-10 text-center text-muted-foreground">
                No products or services found.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
