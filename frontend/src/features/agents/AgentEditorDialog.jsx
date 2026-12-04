import React, { useEffect, useState } from 'react';

import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';

import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';

export default function AgentEditorDialog({ agent, config, onClose, onSaved }) {
  const [providers, setProviders] = useState([]);

  const [draft, setDraft] = useState({
    agent_id: agent.id,
    provider: config.provider || '',
    model: config.model || '',
    custom_instructions: config.custom_instructions || '',
    enabled: Boolean(config.enabled),
  });

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;

    async function loadProviders() {
      try {
        const result = await window.orbit.ai.list();

        if (result.error) {
          throw new Error(result.error);
        }

        if (active) {
          setProviders(result.data.filter((row) => row.configured));
        }
      } catch (err) {
        if (active) setError(err.message);
      } finally {
        if (active) setLoading(false);
      }
    }

    void loadProviders();

    return () => {
      active = false;
    };
  }, []);

  const models = providers.find((row) => row.id === draft.provider)?.models || [];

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
      const result = await window.orbit.agents.saveConfig(draft);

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
    'h-8 w-full rounded-md border border-border bg-background px-2 text-xs text-foreground';

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !saving) onClose();
      }}
    >
      <DialogContent className="sm:max-w-lg" showCloseButton={!saving}>
        <DialogHeader>
          <DialogTitle>Configure agent</DialogTitle>

          <DialogDescription>{agent.name}</DialogDescription>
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

          <fieldset disabled={saving || loading} className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <label className="space-y-1">
                <span className="text-xs font-medium">AI provider</span>

                <select
                  required
                  className={fieldClass}
                  value={draft.provider}
                  onChange={(event) =>
                    setDraft((previous) => ({
                      ...previous,
                      provider: event.target.value,
                      model: '',
                    }))
                  }
                >
                  <option value="">Select provider</option>

                  {providers.map((provider) => (
                    <option key={provider.id} value={provider.id}>
                      {provider.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-xs font-medium">AI model</span>

                <select
                  required
                  disabled={!draft.provider}
                  className={fieldClass}
                  value={draft.model}
                  onChange={(event) => update('model', event.target.value)}
                >
                  <option value="">Select model</option>

                  {models.map((model) => (
                    <option key={model.id} value={model.id}>
                      {model.name || model.id}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {!loading && providers.length === 0 && (
              <p className="text-xs text-muted-foreground">
                Configure an AI provider in Profile settings → APIs & AI models.
              </p>
            )}

            <label className="block space-y-1">
              <span className="text-xs font-medium">Additional instructions</span>

              <textarea
                rows={6}
                maxLength={10000}
                className="w-full resize-y rounded-md border border-border bg-background p-2 text-xs text-foreground"
                value={draft.custom_instructions}
                placeholder="Additional accounting preferences and instructions..."
                onChange={(event) => update('custom_instructions', event.target.value)}
              />

              <span className="block text-xs text-muted-foreground">
                These instructions cannot override the agent's governing rules.
              </span>
            </label>

            <div className="flex items-center justify-between rounded-md border border-border p-3">
              <div>
                <div className="text-xs font-medium">Enable agent</div>

                <div className="mt-1 text-xs text-muted-foreground">
                  Enable this agent configuration.
                </div>
              </div>

              <Switch
                aria-label="Enable agent"
                checked={draft.enabled}
                onCheckedChange={(checked) => update('enabled', checked)}
              />
            </div>
          </fieldset>

          <DialogFooter>
            <Button type="button" variant="outline" disabled={saving} onClick={onClose}>
              Cancel
            </Button>

            <Button
              type="submit"
              disabled={
                saving ||
                loading ||
                !draft.provider ||
                !models.some((model) => model.id === draft.model)
              }
            >
              {saving ? 'Saving...' : 'Save configuration'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
