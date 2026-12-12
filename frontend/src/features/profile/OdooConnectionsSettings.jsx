import React, { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

const empty = { name: '', origin: '', database: '', login: '', secret: '' };
const fields = [
  { key: 'name', label: 'Connection name', maxLength: 100 },
  { key: 'origin', label: 'Odoo URL', type: 'url', placeholder: 'https://odoo.example.com' },
  { key: 'database', label: 'Database', maxLength: 100 },
  { key: 'login', label: 'Login', maxLength: 200 },
];

async function unwrap(request) {
  const result = await request;
  if (result.error) throw new Error(result.error);
  return result.data;
}

export default function OdooConnectionsSettings() {
  const [connections, setConnections] = useState([]);
  const [draft, setDraft] = useState(empty);
  const [loading, setLoading] = useState(true);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [loadError, setLoadError] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let active = true;

    unwrap(window.orbit.invoices.connections({}))
      .then((rows) => {
        if (!active) return;
        setConnections(rows);
        if (rows.length) setDraft({ ...rows[0], secret: '' });
      })
      .catch((err) => {
        if (active) setLoadError(err.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [loadAttempt]);

  function select(id) {
    const row = connections.find((connection) => connection.id === id);
    setDraft(row ? { ...row, secret: '' } : empty);
    setError('');
    setNotice('');
  }

  function change(key, value) {
    setDraft((previous) => ({ ...previous, [key]: value }));
    setError('');
    setNotice('');
  }

  async function save(event) {
    event.preventDefault();
    if (saving) return;

    setSaving(true);
    setError('');
    setNotice('');

    try {
      const rows = await unwrap(window.orbit.invoices.saveConnection({
        ...draft,
        origin: draft.origin.trim(),
      }));
      const saved = draft.id
        ? rows.find((row) => row.id === draft.id)
        : rows.find((row) => !connections.some((previous) => previous.id === row.id));

      setConnections(rows);
      setDraft(saved ? { ...saved, secret: '' } : empty);
      setNotice('Connection verified and saved.');
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="max-w-3xl">
      <h2>Odoo connections</h2>

      {loading ? (
        <p role="status" className="text-sm text-muted-foreground">Loading connections…</p>
      ) : loadError ? (
        <div className="space-y-3">
          <p role="alert" className="text-sm text-destructive">{loadError}</p>
          <Button variant="outline" onClick={() => {
            setLoading(true);
            setLoadError('');
            setLoadAttempt((attempt) => attempt + 1);
          }}>
            Retry
          </Button>
        </div>
      ) : (
        <>
          <div className="mb-4 flex flex-wrap items-end gap-2">
            {connections.length > 0 && (
              <label className="grid min-w-48 flex-1 gap-1.5 text-sm">
                Saved connection
                <select
                  className="h-8 w-full rounded-lg border border-input bg-background px-2.5"
                  value={draft.id || ''}
                  disabled={saving}
                  onChange={(event) => select(event.target.value)}
                >
                  {!draft.id && <option value="">Choose a saved connection</option>}
                  {connections.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
                </select>
              </label>
            )}
            <Button type="button" variant="outline" disabled={saving} onClick={() => select('')}>
              <Plus />
              New connection
            </Button>
          </div>

          <form onSubmit={save} aria-label={draft.id ? 'Edit Odoo connection' : 'New Odoo connection'}>
            <fieldset disabled={saving} className="grid gap-3 sm:grid-cols-2">
              {fields.map(({ key, label, type = 'text', ...inputProps }) => (
                <label key={key} className="grid gap-1.5 text-sm">
                  {label}
                  <Input
                    {...inputProps}
                    type={type}
                    required
                    autoComplete="off"
                    value={draft[key]}
                    onChange={(event) => change(key, event.target.value)}
                  />
                </label>
              ))}

              <label className="grid gap-1.5 text-sm sm:col-span-2">
                Password or API key
                <Input
                  type="password"
                  autoComplete="new-password"
                  maxLength={2000}
                  required={!draft.id}
                  aria-describedby="odoo-connection-credential-help"
                  value={draft.secret}
                  onChange={(event) => change('secret', event.target.value)}
                />
                <span id="odoo-connection-credential-help" className="text-xs text-muted-foreground">
                  {draft.id
                    ? 'Leave blank to keep the saved credential. Changing the URL, database, or login requires entering a credential.'
                    : 'Enter the credential for this Odoo URL, database, and login.'}
                </span>
              </label>

              <div className="sm:col-span-2">
                <Button type="submit">{saving ? 'Testing connection…' : 'Test and save'}</Button>
              </div>
            </fieldset>
          </form>

          {error && <p role="alert" className="mt-3 text-sm text-destructive">{error}</p>}
          {notice && <p role="status" className="mt-3 text-sm">{notice}</p>}
        </>
      )}
    </section>
  );
}
