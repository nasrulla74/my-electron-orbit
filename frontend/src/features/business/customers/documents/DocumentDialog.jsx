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

import { documentApi } from '../document-api.js';

import { documentCategories, documentDefaults } from './document-definitions.js';

const fields = [
  { name: 'title', label: 'Document title', required: true },
  { name: 'reference_number', label: 'Reference number' },
  { name: 'issuing_authority', label: 'Issuing authority' },
  { name: 'issue_date', label: 'Issue date', type: 'date' },
  { name: 'expiry_date', label: 'Expiry date', type: 'date' },
];

export default function DocumentDialog({ customerId, document, onClose, onSaved }) {
  const [form, setForm] = useState({
    ...documentDefaults,
    ...document,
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
      const result = document
        ? await documentApi.update(customerId, document.id, form)
        : await documentApi.create(customerId, form);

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
          <DialogTitle>{document ? 'Edit document' : 'New document'}</DialogTitle>

          <DialogDescription>Manage customer document information.</DialogDescription>
        </DialogHeader>

        <form onSubmit={save} className="space-y-4">
          <div className="space-y-1">
            <label htmlFor="document-category" className="text-xs font-medium">
              Category
            </label>

            <select
              id="document-category"
              className="h-9 w-full rounded-md border bg-background px-2 text-xs"
              value={form.category}
              disabled={saving}
              onChange={(event) => update('category', event.target.value)}
            >
              {documentCategories.map((category) => (
                <option key={category.value} value={category.value}>
                  {category.label}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            {fields.map((field) => (
              <div
                key={field.name}
                className={`space-y-1 ${field.name === 'title' ? 'col-span-2' : ''}`}
              >
                <label htmlFor={`document-${field.name}`} className="text-xs font-medium">
                  {field.label}
                </label>

                <Input
                  id={`document-${field.name}`}
                  type={field.type || 'text'}
                  required={field.required}
                  disabled={saving}
                  value={form[field.name] ?? ''}
                  onChange={(event) => update(field.name, event.target.value)}
                />
              </div>
            ))}
          </div>

          <div className="space-y-1">
            <label className="text-xs font-medium">Internal notes</label>

            <textarea
              aria-label="Internal notes"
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
              Cancel
            </Button>

            <Button type="submit" size="sm" disabled={saving}>
              <Save size={14} />
              {saving ? 'Saving...' : 'Save document'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
