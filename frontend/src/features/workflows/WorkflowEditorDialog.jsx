import React, { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';

import { IconButton } from '@/components/common/icon-button';
import { Button } from '@/components/ui/button';

import { emptyWorkflow, defaultOutputFormat } from './workflow-defaults.js';

async function unwrap(promise) {
  const result = await promise;

  if (result.error) {
    throw new Error(result.error);
  }

  return result.data;
}

export default function WorkflowEditorDialog({ workflow, onClose, onSaved }) {
  const dialogRef = useRef(null);

  const [draft, setDraft] = useState(() => ({
    ...emptyWorkflow(),
    ...workflow,
  }));

  const original = useRef(JSON.stringify(draft));

  const [connections, setConnections] = useState([]);
  const [providers, setProviders] = useState([]);
  const [companies, setCompanies] = useState([]);
  const [journals, setJournals] = useState([]);

  const [loading, setLoading] = useState(true);
  const [loadingCompanies, setLoadingCompanies] = useState(false);
  const [loadingJournals, setLoadingJournals] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const dialog = dialogRef.current;

    dialog.showModal();

    return () => {
      if (dialog.open) dialog.close();
    };
  }, []);

  // Load saved Odoo and AI connections.

  useEffect(() => {
    let active = true;

    Promise.all([unwrap(window.orbit.invoices.connections({})), unwrap(window.orbit.ai.list())])
      .then(([connectionRows, providerRows]) => {
        if (!active) return;

        setConnections(connectionRows);

        setProviders(providerRows.filter((row) => row.configured));
      })
      .catch((err) => {
        if (active) setError(err.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  // Load companies when connection changes.

  useEffect(() => {
    let active = true;

    setCompanies([]);
    setLoadingCompanies(false);

    if (!draft.connection_id) return;

    setLoadingCompanies(true);

    unwrap(
      window.orbit.invoices.options({
        connection: draft.connection_id,
      }),
    )
      .then((value) => {
        if (active) setCompanies(value.companies);
      })
      .catch((err) => {
        if (active) setError(err.message);
      })
      .finally(() => {
        if (active) setLoadingCompanies(false);
      });

    return () => {
      active = false;
    };
  }, [draft.connection_id]);

  // Load journals when company or document type changes.

  useEffect(() => {
    let active = true;

    setJournals([]);
    setLoadingJournals(false);

    if (!draft.connection_id || !draft.company_id) {
      return;
    }

    setLoadingJournals(true);

    unwrap(
      window.orbit.invoices.options({
        connection: draft.connection_id,
        company: Number(draft.company_id),
        kind: draft.document_type,
      }),
    )
      .then((value) => {
        if (!active) return;

        const journalType = draft.document_type === 'out_invoice' ? 'sale' : 'purchase';

        setJournals(value.journals.filter((row) => row.type === journalType));
      })
      .catch((err) => {
        if (active) setError(err.message);
      })
      .finally(() => {
        if (active) setLoadingJournals(false);
      });

    return () => {
      active = false;
    };
  }, [draft.connection_id, draft.company_id, draft.document_type]);

  const models = providers.find((row) => row.id === draft.ai_provider)?.models || [];

  function update(key, value) {
    setDraft((previous) => ({
      ...previous,
      [key]: value,
    }));
  }

  function close() {
    if (saving) return;

    if (
      JSON.stringify(draft) !== original.current &&
      !window.confirm('Discard unsaved workflow changes?')
    ) {
      return;
    }

    onClose();
  }

  async function save(event) {
    event.preventDefault();

    if (saving) return;

    setSaving(true);
    setError('');

    try {
      const saved = await unwrap(window.orbit.invoices.saveWorkflow(draft));

      onSaved(saved);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className="workflow-editor-dialog"
      aria-labelledby="workflow-editor-title"
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
    >
      <div className="workflow-dialog-header">
        <h2 id="workflow-editor-title">{workflow?.id ? 'Edit workflow' : 'New workflow'}</h2>

        <IconButton icon={X} label="Close" disabled={saving} onClick={close} />
      </div>

      <form onSubmit={save}>
        <div className="workflow-dialog-content">
          {error && (
            <div
              role="alert"
              className="mb-3 rounded-md border border-destructive p-2 text-xs text-destructive"
            >
              {error}
            </div>
          )}

          <fieldset disabled={saving || loading}>
            <div className="workflow-form-section">
              <h3>General information</h3>

              <label>
                Workflow name *
                <input
                  required
                  maxLength={120}
                  value={draft.name}
                  placeholder="Supplier invoices"
                  onChange={(event) => update('name', event.target.value)}
                />
              </label>

              <label>
                Description
                <input
                  maxLength={2000}
                  value={draft.description}
                  onChange={(event) => update('description', event.target.value)}
                />
              </label>
            </div>

            <div className="workflow-form-section">
              <h3>Odoo configuration</h3>

              <div className="workflow-form-grid">
                <label>
                  Connection *
                  <select
                    required
                    value={draft.connection_id}
                    onChange={(event) =>
                      setDraft((previous) => ({
                        ...previous,
                        connection_id: event.target.value,
                        company_id: '',
                        journal_id: '',
                      }))
                    }
                  >
                    <option value="">Select connection</option>

                    {connections.map((row) => (
                      <option key={row.id} value={row.id}>
                        {row.name}
                      </option>
                    ))}
                  </select>
                </label>

                <label>
                  Company *
                  <select
                    required
                    disabled={loadingCompanies}
                    value={draft.company_id}
                    onChange={(event) =>
                      setDraft((previous) => ({
                        ...previous,
                        company_id: event.target.value,
                        journal_id: '',
                      }))
                    }
                  >
                    <option value="">{loadingCompanies ? 'Loading...' : 'Select company'}</option>

                    {companies.map((row) => (
                      <option key={row.id} value={row.id}>
                        {row.name}
                      </option>
                    ))}
                  </select>
                </label>

                <label>
                  Document type *
                  <select
                    value={draft.document_type}
                    onChange={(event) => {
                      const kind = event.target.value;

                      setDraft((previous) => ({
                        ...previous,
                        document_type: kind,
                        journal_id: '',
                        output_format:
                          previous.output_format === defaultOutputFormat(previous.document_type)
                            ? defaultOutputFormat(kind)
                            : previous.output_format,
                      }));
                    }}
                  >
                    <option value="in_invoice">Vendor bill</option>

                    <option value="out_invoice">Customer invoice</option>
                  </select>
                </label>

                <label>
                  Journal *
                  <select
                    required
                    disabled={loadingJournals}
                    value={draft.journal_id}
                    onChange={(event) => update('journal_id', event.target.value)}
                  >
                    <option value="">{loadingJournals ? 'Loading...' : 'Select journal'}</option>

                    {journals.map((row) => (
                      <option key={row.id} value={row.id}>
                        {row.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </div>

            <div className="workflow-form-section">
              <h3>AI configuration</h3>

              <div className="workflow-form-grid">
                <label>
                  AI provider *
                  <select
                    required
                    value={draft.ai_provider}
                    onChange={(event) =>
                      setDraft((previous) => ({
                        ...previous,
                        ai_provider: event.target.value,
                        ai_model: '',
                      }))
                    }
                  >
                    <option value="">Select provider</option>

                    {providers.map((row) => (
                      <option key={row.id} value={row.id}>
                        {row.name}
                      </option>
                    ))}
                  </select>
                </label>

                <label>
                  AI model *
                  <select
                    required
                    value={draft.ai_model}
                    onChange={(event) => update('ai_model', event.target.value)}
                  >
                    <option value="">Select model</option>

                    {models.map((row) => (
                      <option key={row.id} value={row.id}>
                        {row.name || row.id}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </div>

            <div className="workflow-form-section">
              <h3>Extraction configuration</h3>

              <label>
                Custom prompt *
                <textarea
                  required
                  rows={7}
                  maxLength={30000}
                  value={draft.prompt}
                  onChange={(event) => update('prompt', event.target.value)}
                />
              </label>

              <label>
                Output format *
                <textarea
                  required
                  rows={12}
                  maxLength={10000}
                  value={draft.output_format}
                  onChange={(event) => update('output_format', event.target.value)}
                />
              </label>
            </div>
          </fieldset>
        </div>

        <div className="workflow-dialog-footer">
          <Button type="button" variant="outline" disabled={saving} onClick={close}>
            Cancel
          </Button>

          <Button
            type="submit"
            disabled={
              loading ||
              loadingCompanies ||
              loadingJournals ||
              saving ||
              !companies.some((row) => Number(row.id) === Number(draft.company_id)) ||
              !journals.some((row) => Number(row.id) === Number(draft.journal_id)) ||
              !models.some((row) => row.id === draft.ai_model)
            }
          >
            {saving ? 'Saving...' : 'Save workflow'}
          </Button>
        </div>
      </form>
    </dialog>
  );
}
