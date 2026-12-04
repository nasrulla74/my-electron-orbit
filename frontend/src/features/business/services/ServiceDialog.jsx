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

import { serviceApi } from './service-api.js';

import { toMinorUnits, fromMinorUnits } from './service-utils.js';

const defaults = {
  code: '',
  name: '',
  category_id: '',
  description: '',
  item_type: 'service',
  unit_of_measure: 'Unit',
  billing_type: 'one_time',
  billing_interval: 'monthly',
  sale_enabled: true,
  notes: '',
};

const selectClass = 'h-9 w-full rounded-md border bg-background px-2 text-xs';

export default function ServiceDialog({ service, categories, onClose, onSaved }) {
  const [form, setForm] = useState({
    ...defaults,
    ...service,
    category_id: service?.category_id ?? '',
    mvr_price: fromMinorUnits(service?.mvr_price_minor),
    usd_price: fromMinorUnits(service?.usd_price_minor),
  });

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  function update(name, value) {
    setForm((previous) => ({
      ...previous,
      [name]: value,
    }));
  }

  function field(name, label, required = false) {
    return (
      <div className="space-y-1">
        <label htmlFor={name} className="text-xs font-medium">
          {label}
        </label>

        <Input
          id={name}
          required={required}
          disabled={saving}
          value={form[name] ?? ''}
          onChange={(event) => update(name, event.target.value)}
        />
      </div>
    );
  }

  async function save(event) {
    event.preventDefault();

    if (saving) return;

    setSaving(true);
    setError('');

    try {
      const input = {
        ...form,
        category_id: form.category_id || null,
        mvr_price_minor: toMinorUnits(form.mvr_price),
        usd_price_minor: toMinorUnits(form.usd_price),
        billing_interval: form.billing_type === 'one_time' ? 'none' : form.billing_interval,
      };

      const result = service
        ? await serviceApi.update(service.id, input)
        : await serviceApi.create(input);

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
      <DialogContent className="max-h-[90vh] overflow-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{service ? 'Edit item' : 'New product / service'}</DialogTitle>

          <DialogDescription>Configure catalogue information and sale prices.</DialogDescription>
        </DialogHeader>

        <form onSubmit={save} className="space-y-4">
          <section className="grid grid-cols-2 gap-3">
            {field('code', 'Internal reference', true)}
            {field('name', 'Name', true)}

            <div className="space-y-1">
              <label className="text-xs font-medium">Item type</label>

              <select
                className={selectClass}
                value={form.item_type}
                disabled={saving}
                onChange={(event) => update('item_type', event.target.value)}
              >
                <option value="service">Service</option>
                <option value="product">Product</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium">Category</label>

              <select
                className={selectClass}
                value={form.category_id}
                disabled={saving}
                onChange={(event) => update('category_id', event.target.value)}
              >
                <option value="">No category</option>

                {categories
                  .filter(
                    (category) =>
                      category.status === 'active' || category.id === service?.category_id,
                  )
                  .map((category) => (
                    <option key={category.id} value={category.id}>
                      {category.name}
                    </option>
                  ))}
              </select>
            </div>

            {field('unit_of_measure', 'Unit of measure')}

            <div className="space-y-1">
              <label className="text-xs font-medium">Billing type</label>

              <select
                className={selectClass}
                value={form.billing_type}
                disabled={saving}
                onChange={(event) => {
                  const value = event.target.value;

                  setForm((previous) => ({
                    ...previous,
                    billing_type: value,
                    billing_interval: value === 'recurring' ? 'monthly' : 'none',
                  }));
                }}
              >
                <option value="one_time">One-time</option>
                <option value="recurring">Recurring</option>
              </select>
            </div>

            {form.billing_type === 'recurring' && (
              <div className="space-y-1">
                <label className="text-xs font-medium">Billing interval</label>

                <select
                  className={selectClass}
                  value={form.billing_interval}
                  disabled={saving}
                  onChange={(event) => update('billing_interval', event.target.value)}
                >
                  <option value="monthly">Monthly</option>
                  <option value="quarterly">Quarterly</option>
                  <option value="semiannual">Semiannual</option>
                  <option value="annual">Annual</option>
                </select>
              </div>
            )}
          </section>

          <div className="space-y-1">
            <label className="text-xs font-medium">Sales description</label>

            <textarea
              className="min-h-20 w-full rounded-md border bg-background p-2 text-xs"
              value={form.description ?? ''}
              disabled={saving}
              onChange={(event) => update('description', event.target.value)}
            />
          </div>

          <section className="space-y-3 rounded-md border p-3">
            <h3 className="text-xs font-semibold">Sales pricing</h3>

            <div className="grid grid-cols-2 gap-3">
              {field('mvr_price', 'Sale price (MVR)')}
              {field('usd_price', 'Sale price (USD)')}
            </div>

            <p className="text-xs text-muted-foreground">
              Leave blank if a price is not configured.
            </p>
          </section>

          <label className="flex items-center gap-2 text-xs">
            <input
              type="checkbox"
              checked={Boolean(form.sale_enabled)}
              disabled={saving}
              onChange={(event) => update('sale_enabled', event.target.checked)}
            />
            Available for sale
          </label>

          <div className="space-y-1">
            <label className="text-xs font-medium">Internal notes</label>

            <textarea
              className="min-h-16 w-full rounded-md border bg-background p-2 text-xs"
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
            <Button type="button" variant="outline" size="sm" disabled={saving} onClick={onClose}>
              Cancel
            </Button>

            <Button type="submit" size="sm" disabled={saving}>
              <Save size={14} />
              {saving ? 'Saving...' : 'Save item'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
