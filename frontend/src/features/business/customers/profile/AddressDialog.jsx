import React, { useState } from 'react';
import { Save } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';

import { addressApi } from '../address-api.js';

const defaults = {
  address_type: 'registered',
  label: '',
  address_line_1: '',
  address_line_2: '',
  island: '',
  atoll: '',
  country: 'Maldives',
  postal_code: '',
  is_default: false,
  notes: '',
};

const fields = [
  { name: 'label', label: 'Address label', required: true },
  { name: 'address_line_1', label: 'Address line 1', required: true },
  { name: 'address_line_2', label: 'Address line 2' },
  { name: 'island', label: 'Island' },
  { name: 'atoll', label: 'Atoll' },
  { name: 'country', label: 'Country' },
  { name: 'postal_code', label: 'Postal code' },
];

export default function AddressDialog({ customerId, address, onClose, onSaved }) {
  const [form, setForm] = useState({
    ...defaults,
    ...address,
  });

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  function update(name, value) {
    setForm((previous) => ({
      ...previous,
      [name]: value,
    }));
  }

  async function save(event) {
    event.preventDefault();

    if (saving) return;

    setSaving(true);
    setError('');

    try {
      const result = address
        ? await addressApi.update(customerId, address.id, form)
        : await addressApi.create(customerId, form);

      onSaved(result);
    } catch (error) {
      setError(error.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !saving) onClose();
      }}
    >
      <DialogContent className="max-h-[90vh] overflow-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{address ? 'Edit address' : 'New address'}</DialogTitle>

          <DialogDescription>Manage customer addresses.</DialogDescription>
        </DialogHeader>

        <form onSubmit={save} className="space-y-4">
          <div className="space-y-1">
            <label htmlFor="address-type" className="text-xs font-medium">
              Address type
            </label>

            <select
              id="address-type"
              className="h-9 w-full rounded-md border bg-background px-2 text-xs"
              value={form.address_type}
              disabled={saving}
              onChange={(event) => update('address_type', event.target.value)}
            >
              <option value="registered">Registered</option>
              <option value="billing">Billing</option>
              <option value="delivery">Delivery</option>
              <option value="branch">Branch</option>
              <option value="other">Other</option>
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            {fields.map((field) => (
              <div key={field.name} className="space-y-1">
                <label htmlFor={`address-${field.name}`} className="text-xs font-medium">
                  {field.label}
                </label>

                <Input
                  id={`address-${field.name}`}
                  required={field.required}
                  disabled={saving}
                  value={form[field.name] ?? ''}
                  onChange={(event) => update(field.name, event.target.value)}
                />
              </div>
            ))}
          </div>

          <textarea
            aria-label="Internal notes"
            placeholder="Internal notes"
            className="min-h-20 w-full rounded-md border bg-background p-2 text-sm"
            value={form.notes ?? ''}
            disabled={saving}
            onChange={(event) => update('notes', event.target.value)}
          />

          <label className="flex items-center gap-2 text-xs">
            <input
              type="checkbox"
              checked={Boolean(form.is_default)}
              disabled={saving}
              onChange={(event) => update('is_default', event.target.checked)}
            />
            Default address for this type
          </label>

          {error && (
            <p role="alert" className="text-xs text-destructive">
              {error}
            </p>
          )}

          <div className="flex justify-end gap-2 border-t pt-3">
            <Button type="button" size="sm" variant="outline" disabled={saving} onClick={onClose}>
              Cancel
            </Button>

            <Button type="submit" size="sm" disabled={saving}>
              <Save size={14} />
              {saving ? 'Saving...' : 'Save address'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
