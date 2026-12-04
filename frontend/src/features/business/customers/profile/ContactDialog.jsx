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

import { contactApi } from '../contact-api.js';

const defaults = {
  name: '',
  designation: '',
  department: '',
  email: '',
  phone: '',
  mobile: '',
  is_primary: false,
  notes: '',
};

const fields = [
  { name: 'name', label: 'Full name', required: true },
  { name: 'designation', label: 'Designation' },
  { name: 'department', label: 'Department' },
  { name: 'email', label: 'Email', type: 'email' },
  { name: 'phone', label: 'Phone' },
  { name: 'mobile', label: 'Mobile' },
];

export default function ContactDialog({ customerId, contact, onClose, onSaved }) {
  const [form, setForm] = useState({
    ...defaults,
    ...contact,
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
      const result = contact
        ? await contactApi.update(customerId, contact.id, form)
        : await contactApi.create(customerId, form);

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
          <DialogTitle>{contact ? 'Edit contact' : 'New contact'}</DialogTitle>

          <DialogDescription>Manage customer contact information.</DialogDescription>
        </DialogHeader>

        <form onSubmit={save} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            {fields.map((field) => (
              <div key={field.name} className="space-y-1">
                <label htmlFor={`contact-${field.name}`} className="text-xs font-medium">
                  {field.label}
                </label>

                <Input
                  id={`contact-${field.name}`}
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
            <label htmlFor="contact-notes" className="text-xs font-medium">
              Internal notes
            </label>

            <textarea
              id="contact-notes"
              className="min-h-20 w-full rounded-md border bg-background p-2 text-sm"
              value={form.notes ?? ''}
              disabled={saving}
              onChange={(event) => update('notes', event.target.value)}
            />
          </div>

          <label className="flex items-center gap-2 text-xs">
            <input
              type="checkbox"
              checked={Boolean(form.is_primary)}
              disabled={saving}
              onChange={(event) => update('is_primary', event.target.checked)}
            />
            Primary contact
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
              {saving ? 'Saving...' : 'Save contact'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
