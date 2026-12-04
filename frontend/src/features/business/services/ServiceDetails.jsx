import React from 'react';

import { X, Pencil, Archive, ArchiveRestore } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';

import { formatPrice, billingLabel } from './service-utils.js';

export default function ServiceDetails({ service, busy, onClose, onEdit, onStatusChange }) {
  const fields = [
    ['Internal reference', service.code],
    ['Type', service.item_type],
    ['Category', service.category_name],
    ['Unit', service.unit_of_measure],
    ['Billing', billingLabel(service)],
    ['MVR price', formatPrice(service.mvr_price_minor)],
    ['USD price', formatPrice(service.usd_price_minor, 'USD')],
    ['Available for sale', service.sale_enabled ? 'Yes' : 'No'],
  ];

  return (
    <aside className="min-w-0 rounded-md border bg-card">
      <div className="flex items-center justify-between border-b p-3">
        <h3 className="text-xs font-semibold">Item details</h3>

        <Button size="icon" variant="ghost" title="Close details" onClick={onClose}>
          <X size={15} />
        </Button>
      </div>

      <div className="space-y-4 p-3">
        <div>
          <h2 className="break-words text-sm font-semibold">{service.name}</h2>

          <Badge variant="outline" className="mt-1 capitalize">
            {service.status}
          </Badge>
        </div>

        {fields.map(([label, value]) => (
          <div key={label} className="flex justify-between gap-3 text-xs">
            <span className="text-muted-foreground">{label}</span>

            <span className="break-words text-right font-medium">{value ?? '—'}</span>
          </div>
        ))}

        <section className="space-y-2 border-t pt-3">
          <h4 className="text-xs font-semibold">Sales description</h4>

          <p className="whitespace-pre-wrap break-words text-xs">
            {service.description || 'No description.'}
          </p>
        </section>

        <div className="flex gap-1 border-t pt-3">
          <Button size="icon" variant="outline" title="Edit item" disabled={busy} onClick={onEdit}>
            <Pencil size={14} />
          </Button>

          <Button
            size="icon"
            variant="outline"
            title={service.status === 'active' ? 'Archive item' : 'Restore item'}
            disabled={busy}
            onClick={() => onStatusChange(service.status === 'active' ? 'archived' : 'active')}
          >
            {service.status === 'active' ? <Archive size={14} /> : <ArchiveRestore size={14} />}
          </Button>
        </div>
      </div>
    </aside>
  );
}
