import React, { useState } from 'react';
import { Upload } from 'lucide-react';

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

export default function DocumentRenewalDialog({ customerId, document, onClose, onSaved }) {
  const [form, setForm] = useState({
    issue_date: '',
    expiry_date: '',
    notes: '',
  });

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  function update(name, value) {
    setForm((previous) => ({
      ...previous,
      [name]: value,
    }));
  }

  async function upload(event) {
    event.preventDefault();

    if (saving) return;

    setSaving(true);
    setError('');

    try {
      const result = await documentApi.upload(customerId, document.id, form);

      if (!result.canceled) {
        onSaved(result.version);
      }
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
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Renew document</DialogTitle>

          <DialogDescription>{document.title}</DialogDescription>
        </DialogHeader>

        <form onSubmit={upload} className="space-y-4">
          <div className="rounded-md border bg-muted/30 p-3 text-xs">
            The previous document version will be preserved.
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label htmlFor="renewal-issue" className="text-xs font-medium">
                New issue date
              </label>

              <Input
                id="renewal-issue"
                type="date"
                value={form.issue_date}
                disabled={saving}
                onChange={(event) => update('issue_date', event.target.value)}
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="renewal-expiry" className="text-xs font-medium">
                New expiry date
              </label>

              <Input
                id="renewal-expiry"
                type="date"
                value={form.expiry_date}
                min={form.issue_date || undefined}
                disabled={saving}
                onChange={(event) => update('expiry_date', event.target.value)}
              />
            </div>
          </div>

          <textarea
            className="min-h-20 w-full rounded-md border bg-background p-2 text-xs"
            placeholder="Version notes..."
            aria-label="Version notes"
            value={form.notes}
            disabled={saving}
            onChange={(event) => update('notes', event.target.value)}
          />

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
              <Upload size={15} />
              {saving ? 'Uploading...' : 'Select and upload file'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
