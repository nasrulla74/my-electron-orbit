import React, { useState } from 'react';

import { CalendarDays, Archive } from 'lucide-react';

import { Button } from '@/components/ui/button';

import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';

export default function KnowledgeLifecycleDialog({ version, versions, mode, onClose, onSaved }) {
  const editing = mode === 'effective-period';

  const [draft, setDraft] = useState({
    version_id: version.id,
    effective_from: version.effective_from || '',
    effective_to: version.effective_to || '',
    effective_to_open: Boolean(version.effective_to_open),
    successor_version_id: '',
    notes: '',
    confirmed: false,
  });

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const successors = versions.filter(
    (item) =>
      item.id !== version.id &&
      item.document_id === version.document_id &&
      item.review_status === 'verified' &&
      item.extraction_status === 'completed',
  );

  function update(field, value) {
    setDraft((previous) => ({
      ...previous,
      [field]: value,
    }));
  }

  const validPeriod =
    (!draft.effective_from || !draft.effective_to || draft.effective_from <= draft.effective_to) &&
    (!draft.effective_to_open || Boolean(draft.effective_from));

  const canSave =
    draft.confirmed &&
    draft.notes.trim() &&
    (editing ? validPeriod : Boolean(draft.successor_version_id));

  async function save(event) {
    event.preventDefault();

    if (saving || !canSave) return;

    setSaving(true);
    setError('');

    try {
      const result = editing
        ? await window.orbit.agents.updateKnowledgeEffectivePeriod(draft)
        : await window.orbit.agents.supersedeKnowledgeVersion(draft);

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

  const fieldClass =
    'h-8 w-full min-w-0 rounded-md border border-border bg-background px-2 text-xs';

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !saving) onClose();
      }}
    >
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl" showCloseButton={!saving}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {editing ? <CalendarDays size={17} /> : <Archive size={17} />}

            {editing ? 'Edit effective period' : 'Supersede document version'}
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
            {editing ? (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <label className="min-w-0 space-y-1">
                    <span className="text-xs font-medium">Effective from</span>

                    <input
                      type="date"
                      value={draft.effective_from}
                      style={{ marginTop: 0 }}
                      onChange={(event) => update('effective_from', event.target.value)}
                      className={fieldClass}
                    />
                  </label>

                  <label className="min-w-0 space-y-1">
                    <span className="text-xs font-medium">Effective to</span>

                    <input
                      type="date"
                      value={draft.effective_to}
                      disabled={draft.effective_to_open}
                      style={{ marginTop: 0 }}
                      onChange={(event) => update('effective_to', event.target.value)}
                      className={fieldClass}
                    />
                  </label>
                </div>

                <div className="flex items-center gap-2">
                  <input
                    id="lifecycle-open-period"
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

                  <label htmlFor="lifecycle-open-period" className="text-xs">
                    Confirmed open-ended effective period
                  </label>
                </div>

                <p className="text-xs text-muted-foreground">
                  Leave dates blank if the legal effective period has not been established.
                </p>
              </>
            ) : (
              <>
                <label className="block space-y-1">
                  <span className="text-xs font-medium">Replacement version</span>

                  <select
                    required
                    value={draft.successor_version_id}
                    onChange={(event) => update('successor_version_id', event.target.value)}
                    className={fieldClass}
                  >
                    <option value="">Select verified replacement</option>

                    {successors.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.version_label || item.original_filename || 'Document version'}
                        {' — '}
                        {item.effective_from || 'Date unknown'}
                      </option>
                    ))}
                  </select>
                </label>

                {successors.length === 0 && (
                  <p className="text-xs text-muted-foreground">
                    No verified replacement version is available for this document.
                  </p>
                )}

                <div className="rounded-md border border-border bg-muted p-3 text-xs text-muted-foreground">
                  The previous version will be preserved for historical reference. Its effective
                  period must be established before supersession.
                </div>
              </>
            )}

            <label className="block space-y-1">
              <span className="text-xs font-medium">Reason and supporting reference *</span>

              <textarea
                required
                rows={4}
                maxLength={5000}
                value={draft.notes}
                onChange={(event) => update('notes', event.target.value)}
                placeholder="Explain the change and cite the official supporting document..."
                className="w-full resize-y rounded-md border border-border bg-background p-2 text-xs"
              />
            </label>

            <div className="flex items-start gap-2 rounded-md border border-border p-3">
              <input
                id="confirm-lifecycle-change"
                type="checkbox"
                checked={draft.confirmed}
                style={{
                  width: 14,
                  height: 14,
                  margin: 0,
                  padding: 0,
                  flexShrink: 0,
                }}
                onChange={(event) => update('confirmed', event.target.checked)}
              />

              <label htmlFor="confirm-lifecycle-change" className="text-xs leading-relaxed">
                I have reviewed the official supporting information and confirm this change.
              </label>
            </div>
          </fieldset>

          <DialogFooter>
            <Button type="button" variant="outline" disabled={saving} onClick={onClose}>
              Cancel
            </Button>

            <Button type="submit" disabled={saving || !canSave}>
              {saving ? 'Saving...' : editing ? 'Save effective period' : 'Supersede version'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
