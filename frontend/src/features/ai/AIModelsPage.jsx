import React, { useEffect, useState } from 'react';
import '../../styles/ai-models.css';

export default function AIModelsPage({ user }) {
  const [rows, setRows] = useState([]);
  const [provider, setProvider] = useState('openai');
  const [apiKey, setApiKey] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const row = rows.find((value) => value.id === provider);

  useEffect(() => {
    let canceled = false;

    if (user) {
      window.orbit.ai
        .list()
        .then((result) => {
          if (canceled) return;

          if (result.error) setError(result.error);
          else setRows(result.data);
        })
        .catch(() => {
          if (!canceled) {
            setError('Could not load provider settings.');
          }
        });
    }

    return () => {
      canceled = true;
    };
  }, [user?.id]);

  async function run(method, extra = {}) {
    setBusy(method);
    setError('');
    setNotice('');

    try {
      const result = await window.orbit.ai[method]({
        provider,
        ...extra,
      });

      if (result.error) throw new Error(result.error);

      setRows(result.data);

      if (method === 'save' || method === 'remove') {
        setApiKey('');
      }

      setNotice(
        {
          save: 'API key saved securely. Test the connection next.',
          test: 'Connection verified and model list refreshed.',
          select: 'Model selection saved.',
          remove: 'Saved key and model selection removed.',
        }[method],
      );
    } catch (err) {
      setError(err.message || 'The request failed.');
    } finally {
      setBusy('');
    }
  }

  if (!user) {
    return (
      <section className="ai-settings">
        <h2>APIs & AI models</h2>
        <p>Sign in to manage your provider connections.</p>
      </section>
    );
  }

  return (
    <section className="ai-settings">
      <h2>APIs & AI models</h2>
      <p>Connect your own provider accounts and choose models for Orbit.</p>

      {error && (
        <p role="alert" className="ai-error">
          {error}
        </p>
      )}

      {notice && (
        <p role="status" className="ai-notice">
          {notice}
        </p>
      )}

      {!rows.length ? (
        <p>Loading providers…</p>
      ) : (
        <>
          <label htmlFor="ai-provider">Provider</label>

          <select
            id="ai-provider"
            value={provider}
            disabled={!!busy}
            onChange={(event) => {
              setProvider(event.target.value);
              setApiKey('');
              setError('');
              setNotice('');
            }}
          >
            {rows.map((value) => (
              <option key={value.id} value={value.id}>
                {value.name}
              </option>
            ))}
          </select>

          <p>{row.configured ? 'API key saved on this device.' : 'No API key saved.'}</p>

          <form
            onSubmit={(event) => {
              event.preventDefault();
              run('save', { apiKey });
            }}
          >
            <label htmlFor="ai-key">{row.configured ? 'Replace API key' : 'API key'}</label>

            <input
              id="ai-key"
              type="password"
              autoComplete="off"
              spellCheck={false}
              value={apiKey}
              disabled={!!busy}
              onChange={(event) => setApiKey(event.target.value)}
            />

            <div className="ai-actions">
              <button type="submit" disabled={!!busy || !apiKey.trim()}>
                {busy === 'save' ? 'Saving…' : 'Save key'}
              </button>

              <button
                type="button"
                disabled={!!busy || !row.configured || !!apiKey.trim()}
                onClick={() => run('test')}
              >
                {busy === 'test' ? 'Testing…' : 'Test connection'}
              </button>

              <button
                type="button"
                disabled={!!busy || !row.configured}
                onClick={() => run('remove')}
              >
                Remove key
              </button>
            </div>
          </form>

          <p>Tests fetch the available model list. They do not generate a response.</p>

          <label htmlFor="ai-model">Selected model</label>

          <select
            id="ai-model"
            value={row.selectedModel}
            disabled={!!busy || !row.models.length}
            onChange={(event) => {
              run('select', { model: event.target.value });
            }}
          >
            <option value="" disabled>
              Test connection, then select a model
            </option>

            {row.models.map((model) => (
              <option key={model.id} value={model.id}>
                {model.name} — {model.id}
              </option>
            ))}
          </select>

          {row.checkedAt && (
            <p>Model list last checked: {new Date(row.checkedAt).toLocaleString()}</p>
          )}

          <p>
            API keys are encrypted on this device. Use each provider’s API key, which is separate
            from a consumer chat subscription.
          </p>
        </>
      )}
    </section>
  );
}
