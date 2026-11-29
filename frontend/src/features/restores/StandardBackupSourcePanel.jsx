import React, { useEffect, useRef, useState } from 'react';

async function request(promise) {
  const result = await promise;
  if (result.error) throw new Error(result.error);
  return result.data;
}

export default function StandardBackupSourcePanel({ record }) {
  const enabled = record.state === 'ready' && record.inspection?.format === 'odoo';

  const [instances, setInstances] = useState([]);
  const [templateId, setTemplateId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (!enabled) return;

    let canceled = false;

    request(window.orbit.servers.localBackupSourceInstances(record.id))
      .then((rows) => {
        if (!canceled) setInstances(rows);
      })
      .catch((err) => {
        if (!canceled) setError(err.message);
      });

    return () => {
      canceled = true;
    };
  }, [enabled, record.id]);

  async function check() {
    setBusy(true);
    setError('');
    setResult(null);

    try {
      const value = await request(
        window.orbit.servers.checkLocalBackupSources({
          id: record.id,
          templateId,
        }),
      );

      if (mounted.current) setResult(value);
    } catch (err) {
      if (mounted.current) setError(err.message);
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  if (!enabled) return null;

  return (
    <section style={{ marginTop: 20 }}>
      <h4>Check addon sources</h4>
      <p>Choose an Odoo 16 instance on this VPS as the code source.</p>

      <select
        value={templateId}
        disabled={busy}
        onChange={(event) => {
          setTemplateId(event.target.value);
          setResult(null);
          setError('');
        }}
      >
        <option value="">Select source instance</option>
        {instances.map((row) => (
          <option key={row.id} value={row.id}>
            {row.name}
          </option>
        ))}
      </select>

      <button
        type="button"
        disabled={busy || !templateId}
        onClick={check}
        style={{
          display: 'block',
          marginTop: 10,
          padding: '8px 12px',
        }}
      >
        {busy ? 'Checking sources…' : 'Check addon sources'}
      </button>

      <p>Checks use a temporary container. Neither database is changed.</p>

      {error && (
        <p role="alert" className="odoo-warning">
          {error}
        </p>
      )}

      {result && (
        <>
          <p className={result.compatible ? 'srv-notice' : 'odoo-warning'}>
            {result.compatible ? 'Source checks passed.' : 'Source checks need attention.'}{' '}
            Installed modules checked: {result.checkedModules}
          </p>

          {result.issues.map((issue, index) => (
            <p key={index}>
              <strong>{issue.module}</strong>: {issue.problem}
            </p>
          ))}

          <p>This is a source check only. New-instance SQL restoration is the next step.</p>
        </>
      )}
    </section>
  );
}
