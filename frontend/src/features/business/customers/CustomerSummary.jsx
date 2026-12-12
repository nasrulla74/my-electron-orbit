import React, { useState } from 'react';
import {
  Building2,
  UserRound,
  X,
  Pencil,
  Archive,
  ArchiveRestore,
  Ban,
  CheckCircle2,
} from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import CustomerContacts from './profile/CustomerContacts.jsx';
import CustomerAddresses from './profile/CustomerAddresses.jsx';
import CustomerOverview from './profile/CustomerOverview.jsx';
import CustomerDocuments from './documents/CustomerDocuments.jsx';

const tabs = [
  'Overview',
  'Contacts',
  'Addresses',
  'Sales',
  'Invoices',
  'Payments',
  'Agreements',
  'Documents',
  'Statement',
];

export default function CustomerSummary({
  customer,
  onClose,
  onEdit,
  onStatusChange,
  busy = false,
}) {
  const [activeTab, setActiveTab] = useState('Overview');

  if (!customer) return null;

  const Icon = customer.customer_type === 'company' ? Building2 : UserRound;

  return (
    <aside className="flex min-h-0 min-w-0 flex-col rounded-md border bg-card">
      <div className="flex items-center justify-between border-b p-3">
        <h3 className="text-xs font-semibold">Customer profile</h3>

        <Button variant="ghost" size="icon" title="Close details" onClick={onClose}>
          <X size={15} />
        </Button>
      </div>

      <div className="space-y-3 border-b p-3">
        <div className="flex items-center gap-3">
          <div className="rounded-md border bg-muted p-3">
            <Icon size={22} />
          </div>

          <div className="min-w-0">
            <h2 className="wrap-break-word text-sm font-semibold">{customer.name}</h2>

            <p className="text-xs text-muted-foreground">{customer.customer_number}</p>

            <Badge variant="outline" className="mt-1 capitalize">
              {customer.status}
            </Badge>
          </div>
        </div>

        <div className="flex flex-wrap gap-1">
          <Button
            size="icon"
            variant="outline"
            title="Edit customer"
            disabled={busy}
            onClick={onEdit}
          >
            <Pencil size={14} />
          </Button>

          {customer.status === 'active' && (
            <Button
              size="icon"
              variant="outline"
              title="Deactivate customer"
              disabled={busy}
              onClick={() => onStatusChange('inactive')}
            >
              <Ban size={14} />
            </Button>
          )}

          {customer.status === 'inactive' && (
            <Button
              size="icon"
              variant="outline"
              title="Activate customer"
              disabled={busy}
              onClick={() => onStatusChange('active')}
            >
              <CheckCircle2 size={14} />
            </Button>
          )}

          {customer.status === 'archived' ? (
            <Button
              size="icon"
              variant="outline"
              title="Restore customer"
              disabled={busy}
              onClick={() => onStatusChange('active')}
            >
              <ArchiveRestore size={14} />
            </Button>
          ) : (
            <Button
              size="icon"
              variant="outline"
              title="Archive customer"
              disabled={busy}
              onClick={() => onStatusChange('archived')}
            >
              <Archive size={14} />
            </Button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap gap-1 border-b p-2">
        {tabs.map((tab) => (
          <Button
            key={tab}
            size="sm"
            variant={activeTab === tab ? 'secondary' : 'ghost'}
            className="h-7 px-2 text-xs"
            onClick={() => setActiveTab(tab)}
          >
            {tab}
          </Button>
        ))}
      </div>

      <div className="min-h-0 flex-1 overflow-auto p-3">
        {activeTab === 'Overview' ? (
          <CustomerOverview customer={customer} />
        ) : activeTab === 'Contacts' ? (
          <CustomerContacts key={customer.id} customerId={customer.id} />
        ) : activeTab === 'Addresses' ? (
          <CustomerAddresses key={customer.id} customerId={customer.id} />
        ) : activeTab === 'Documents' ? (
          <CustomerDocuments key={customer.id} customerId={customer.id} />
        ) : (
          <div className="py-8 text-center text-xs text-muted-foreground">
            {activeTab} will be available in an upcoming step.
          </div>
        )}
      </div>
    </aside>
  );
}
