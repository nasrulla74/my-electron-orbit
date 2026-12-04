import React, { useState } from 'react';

import { ShieldCheck } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';

export default function KnowledgeReviewDialog({ version, onClose, onSaved }) {
  const [draft, setDraft] = useState({
    version_id: version.id,
    decision: 'verified',
    reference_number: version.reference_number || '',
    version_label: version.version_label || '',
    published_date: version.published_date || '',
    consolidated_date: version.consolidated_date || '',
    effective_from: version.effective_from || '',
    effective_to: version.effective_to || '',
    notes: '',
    confirmed: false,
    effective_to_open: Boolean(version.effective_to_open),
  });

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  function update(field, value) {
    setDraft((previous) => ({
      ...previous,
      [field]: value,
    }));
  }

  async function save(event) {
    event.preventDefault();

    if (saving) return;

    setSaving(true);
    setError('');

    try {
      const result = await window.orbit.agents.reviewKnowledgeVersion(draft);

      if (result.error) {
        throw new Error(result.error);
      }

      onSaved(result.data);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  const verifying = draft.decision === 'verified';

  const canSave =
    draft.notes.trim() &&
    (!verifying ||
      (draft.reference_number.trim() &&
        draft.confirmed &&
        version.extraction_status === 'completed' &&
        (!draft.effective_to_open || Boolean(draft.effective_from))));

  const dateFields = [
    {
      key: 'published_date',
      label: 'Publication date',
    },
    {
      key: 'consolidated_date',
      label: 'Consolidation date',
    },
    {
      key: 'effective_from',
      label: 'Effective from',
    },
    {
      key: 'effective_to',
      label: 'Effective to',
    },
  ];

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !saving) onClose();
      }}
    >
      <DialogContent
        className="max-h-[90vh] overflow-y-auto sm:max-w-2xl"
        showCloseButton={!saving}
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ShieldCheck size={18} />
            Review knowledge document
          </DialogTitle>

          <DialogDescription>{version.title}</DialogDescription>
        </DialogHeader>

        <form onSubmit={save} className="space-y-4">
          {error && (
            <div
              role="alert"
              className="rounded-md border border-destructive p-2 text-xs text-destructive"
            >
              {error}
            </div>
          )}

          <fieldset disabled={saving} className="space-y-4">
            <label className="block space-y-1">
              <span className="text-xs font-medium">Review decision</span>

              <select
                value={draft.decision}
                onChange={(event) => update('decision', event.target.value)}
                className="h-8 w-full rounded-md border border-border bg-background px-2 text-xs"
              >
                <option value="verified">Verify document</option>

                <option value="rejected">Reject document</option>
              </select>
            </label>

            {verifying && (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <label className="space-y-1">
                    <span className="text-xs font-medium">Official reference *</span>

                    <Input
                      value={draft.reference_number}
                      maxLength={200}
                      required
                      onChange={(event) => update('reference_number', event.target.value)}
                      placeholder="Official reference number"
                      className="h-8 text-xs"
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="text-xs font-medium">Version</span>

                    <Input
                      value={draft.version_label}
                      maxLength={200}
                      onChange={(event) => update('version_label', event.target.value)}
                      placeholder="Version or amendment"
                      className="h-8 text-xs"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  {dateFields.map(({ key, label }) => (
                    <label key={key} className="min-w-0 space-y-1">
                      <span className="text-xs font-medium">{label}</span>

                      <input
                        type="date"
                        value={draft[key]}
                        disabled={key === 'effective_to' && draft.effective_to_open}
                        onChange={(event) => update(key, event.target.value)}
                        style={{ marginTop: 0 }}
                        className="h-8 min-w-0 w-full rounded-md border border-border bg-background px-2 text-xs"
                      />
                    </label>
                  ))}
                </div>

                <div className="flex items-center gap-2">
                  <input
                    id="effective-period-open"
                    type="checkbox"
                    checked={draft.effective_to_open}
                    style={{
                      width: 14,
                      height: 14,
                      margin: 0,
                      padding: 0,
                      flexShrink: 0,
                    }}
                    onChange={(event) =>
                      setDraft((previous) => ({
                        ...previous,
                        effective_to_open: event.target.checked,

                        effective_to: event.target.checked ? '' : previous.effective_to,
                      }))
                    }
                  />

                  <label htmlFor="effective-period-open" className="text-xs text-muted-foreground">
                    Confirmed open-ended effective period
                  </label>
                </div>

                <p className="text-[11px] text-muted-foreground">
                  Leave unknown dates blank. Publication and legal effective dates are not
                  necessarily the same.
                </p>
              </>
            )}

            <label className="block space-y-1">
              <span className="text-xs font-medium">Review notes *</span>

              <textarea
                rows={4}
                required
                maxLength={5000}
                value={draft.notes}
                onChange={(event) => update('notes', event.target.value)}
                placeholder="Record how the document was verified or why it was rejected..."
                className="w-full resize-y rounded-md border border-border bg-background p-2 text-xs"
              />
            </label>

            {verifying && (
              <div className="flex items-start gap-2 rounded-md border border-border p-3">
                <input
                  id="confirm-knowledge-review"
                  type="checkbox"
                  checked={draft.confirmed}
                  style={{
                    width: 14,
                    height: 14,
                    flexShrink: 0,
                    margin: 0,
                    padding: 0,
                  }}
                  onChange={(event) => update('confirmed', event.target.checked)}
                />

                <label htmlFor="confirm-knowledge-review" className="text-xs leading-relaxed">
                  I have reviewed the original official document and checked its extracted text.
                </label>
              </div>
            )}
          </fieldset>

          <DialogFooter>
            <Button type="button" variant="outline" disabled={saving} onClick={onClose}>
              Cancel
            </Button>

            <Button
              type="submit"
              variant={verifying ? 'default' : 'destructive'}
              disabled={saving || !canSave}
            >
              {saving ? 'Saving...' : verifying ? 'Verify document' : 'Reject document'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
