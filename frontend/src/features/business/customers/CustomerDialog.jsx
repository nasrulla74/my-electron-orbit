import React, { useState } from 'react';
import { Save, X } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';

import { customerApi } from './customer-api.js';

const defaultValues = {
  customer_type: 'company',
  name: '',
  legal_name: '',
  registration_number: '',
  tin: '',
  identity_number: '',
  email: '',
  phone: '',
  mobile: '',
  website: '',
  address_line_1: '',
  address_line_2: '',
  island: '',
  atoll: '',
  country: 'Maldives',
  currency: 'MVR',
  payment_terms_days: 0,
  credit_limit_minor: 0,
  notes: '',
};

export default function CustomerDialog({ customer, onClose, onSaved }) {
  const [form, setForm] = useState({
    ...defaultValues,
    ...customer,
  });

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  function update(name, value) {
    setForm((previous) => ({
      ...previous,
      [name]: value,
    }));
  }

  function field(name, label, type = 'text', required = false) {
    return (
      <div className="space-y-1">
        <label htmlFor={name} className="text-xs font-medium">
          {label}
        </label>

        <Input
          id={name}
          type={type}
          value={form[name] ?? ''}
          required={required}
          disabled={saving}
          onChange={(event) => update(name, event.target.value)}
        />
      </div>
    );
  }

  async function save(event) {
    event.preventDefault();
    setSaving(true);
    setError('');

    try {
      const result = customer
        ? await customerApi.update(customer.id, form)
        : await customerApi.create(form);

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
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{customer ? 'Edit customer' : 'New customer'}</DialogTitle>

          <DialogDescription>
            Manage customer information and billing preferences.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={save} className="space-y-4">
          <section className="space-y-3">
            <h3 className="border-b pb-2 text-xs font-semibold">General information</h3>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label htmlFor="customer_type" className="text-xs font-medium">
                  Customer type
                </label>

                <select
                  id="customer_type"
                  className="h-9 w-full rounded-md border bg-background px-2 text-xs"
                  value={form.customer_type}
                  disabled={saving}
                  onChange={(event) => update('customer_type', event.target.value)}
                >
                  <option value="company">Company</option>
                  <option value="individual">Individual</option>
                </select>
              </div>

              {field('name', 'Customer name', 'text', true)}
              {field('legal_name', 'Legal name')}

              {form.customer_type === 'company'
                ? field('registration_number', 'Registration number')
                : field('identity_number', 'Identity number')}

              {field('tin', 'TIN')}
            </div>
          </section>

          <section className="space-y-3">
            <h3 className="border-b pb-2 text-xs font-semibold">Contact information</h3>

            <div className="grid grid-cols-2 gap-3">
              {field('email', 'Email', 'email')}
              {field('phone', 'Phone')}
              {field('mobile', 'Mobile')}
              {field('website', 'Website')}
            </div>
          </section>

          <section className="space-y-3">
            <h3 className="border-b pb-2 text-xs font-semibold">Address</h3>

            <div className="grid grid-cols-2 gap-3">
              {field('address_line_1', 'Address line 1')}
              {field('address_line_2', 'Address line 2')}
              {field('island', 'Island')}
              {field('atoll', 'Atoll')}
              {field('country', 'Country')}
              {field('postal_code', 'Postal code')}
            </div>
          </section>

          <section className="space-y-3">
            <h3 className="border-b pb-2 text-xs font-semibold">Accounting preferences</h3>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label htmlFor="currency" className="text-xs font-medium">
                  Currency
                </label>

                <select
                  id="currency"
                  className="h-9 w-full rounded-md border bg-background px-2 text-xs"
                  value={form.currency}
                  disabled={saving}
                  onChange={(event) => update('currency', event.target.value)}
                >
                  <option value="MVR">MVR</option>
                  <option value="USD">USD</option>
                </select>
              </div>

              {field('payment_terms_days', 'Payment terms (days)', 'number')}
            </div>
          </section>

          <div className="space-y-1">
            <label htmlFor="notes" className="text-xs font-medium">
              Internal notes
            </label>

            <textarea
              id="notes"
              className="min-h-20 w-full rounded-md border bg-background p-2 text-sm"
              value={form.notes ?? ''}
              disabled={saving}
              onChange={(event) => update('notes', event.target.value)}
            />
          </div>

          {error && (
            <p role="alert" className="text-xs text-destructive">
              {error}
            </p>
          )}

          <div className="flex justify-end gap-2 border-t pt-3">
            <Button type="button" size="sm" variant="outline" disabled={saving} onClick={onClose}>
              <X size={14} />
              Cancel
            </Button>

            <Button type="submit" size="sm" disabled={saving}>
              <Save size={14} />
              {saving ? 'Saving...' : 'Save customer'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
