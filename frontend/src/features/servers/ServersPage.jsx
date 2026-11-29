import React, { useEffect, useState } from 'react';
import { Server, Plus, ArrowLeft, RefreshCw, Trash2, X, KeyRound, ShieldCheck } from 'lucide-react';
import OdooInstancesPanel from '../instances/OdooInstancesPanel.jsx';
import OdooRuntimePanel from '../instances/OdooRuntimePanel.jsx';
import OdooCreatePanel from '../instances/OdooCreatePanel.jsx';
import LocalBackupImportPanel from '../restores/LocalBackupImportPanel.jsx';

import '../../styles/servers.css';

const emptyForm = {
  name: '',
  host: '',
  port: 22,
  username: 'root',
  authType: 'password',
  password: '',
  passphrase: '',
  keyToken: '',
  keyName: '',
  fingerprint: '',
};

async function request(promise) {
  const result = await promise;

  if (result.error) throw new Error(result.error);
  return result.data;
}

function size(bytes) {
  return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
}

function uptime(seconds) {
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  return `${days}d ${hours}h`;
}

function Metric({ label, percent, detail }) {
  const value = Math.max(0, Math.min(100, percent || 0));

  return (
    <div className="srv-metric">
      <div>
        <strong>{label}</strong>
        <span>{detail}</span>
      </div>

      <div className="srv-track">
        <div className={value > 85 ? 'srv-fill high' : 'srv-fill'} style={{ width: `${value}%` }} />
      </div>
    </div>
  );
}

function ServerDashboard({ server, onBack }) {
  const [metrics, setMetrics] = useState(null);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [updated, setUpdated] = useState(null);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    let canceled = false;
    let timer;

    async function refresh() {
      if (document.hidden) {
        timer = setTimeout(refresh, 15000);
        return;
      }

      setRefreshing(true);

      try {
        const result = await request(window.orbit.servers.metrics(server.id));

        if (!canceled) {
          setMetrics(result.metrics);
          setUpdated(new Date());
          setError('');
        }
      } catch (error) {
        if (!canceled) setError(error.message);
      } finally {
        if (!canceled) {
          setRefreshing(false);
          timer = setTimeout(refresh, 15000);
        }
      }
    }

    refresh();

    return () => {
      canceled = true;
      clearTimeout(timer);
    };
  }, [server.id, refreshKey]);

  return (
    <section>
      <button className="srv-back" onClick={onBack}>
        <ArrowLeft size={16} /> Back to servers
      </button>

      <div className="srv-heading">
        <div>
          <h2>{server.name}</h2>
          <p>
            {server.username}@{server.host}:{server.port}
          </p>
        </div>

        <button
          className="srv-icon-button"
          title="Refresh metrics"
          aria-label="Refresh metrics"
          disabled={refreshing}
          onClick={() => setRefreshKey((value) => value + 1)}
        >
          <RefreshCw size={19} />
        </button>
      </div>

      <div className="srv-status">
        <span className={error ? 'srv-dot offline' : metrics ? 'srv-dot' : 'srv-dot pending'} />

        {error
          ? 'Disconnected — displayed metrics may be stale'
          : refreshing
            ? 'Checking server…'
            : metrics
              ? 'Last check successful'
              : 'Waiting for metrics'}
      </div>

      {error && (
        <div className="error" role="alert">
          {error}
        </div>
      )}

      {metrics && (
        <>
          <div className="srv-stat-grid">
            <div className="srv-stat">
              <span>CPU cores</span>
              <strong>{metrics.cores}</strong>
            </div>

            <div className="srv-stat">
              <span>Operating system</span>
              <strong>{metrics.os}</strong>
            </div>

            <div className="srv-stat">
              <span>Uptime</span>
              <strong>{uptime(metrics.uptimeSeconds)}</strong>
            </div>
          </div>

          <div className="srv-panel">
            <Metric label="CPU" percent={metrics.cpuPercent} detail={`${metrics.cpuPercent}%`} />

            <Metric
              label="Memory"
              percent={(metrics.memoryUsed / metrics.memoryTotal) * 100}
              detail={`${size(metrics.memoryUsed)} / ${size(metrics.memoryTotal)}`}
            />

            <Metric
              label="Disk — root filesystem"
              percent={(metrics.diskUsed / metrics.diskTotal) * 100}
              detail={`${size(metrics.diskUsed)} / ${size(metrics.diskTotal)}`}
            />

            <div className="srv-meta">
              <span>Python {metrics.pythonVersion}</span>
              <span>Hostname: {metrics.hostname}</span>
              <span>Updated: {updated?.toLocaleTimeString()}</span>
            </div>
          </div>
        </>
      )}
      <LocalBackupImportPanel key={server.id} serverId={server.id} />
      <OdooRuntimePanel serverId={server.id} />
      <OdooCreatePanel serverId={server.id} />
      <OdooInstancesPanel serverId={server.id} />
    </section>
  );
}

export default function ServersPage() {
  const [servers, setServers] = useState([]);
  const [selected, setSelected] = useState(null);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ ...emptyForm });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [verification, setVerification] = useState(null);
  const [removeTarget, setRemoveTarget] = useState(null);

  async function reload() {
    setServers(await request(window.orbit.servers.list()));
  }

  useEffect(() => {
    reload().catch((error) => setError(error.message));
  }, []);

  function change(key, value) {
    setForm((current) => ({
      ...current,
      [key]: value,
      fingerprint: '',
    }));

    setVerification(null);
    setNotice('');
    setError('');
  }

  async function chooseKey() {
    setBusy(true);
    setError('');

    try {
      const key = await request(window.orbit.servers.chooseKey());

      if (key) {
        setForm((current) => ({
          ...current,
          keyToken: key.token,
          keyName: key.name,
          fingerprint: '',
        }));

        setVerification(null);
        setNotice('');
      }
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }

  async function connect(action) {
    setBusy(true);
    setError('');
    setNotice('');

    try {
      const result = await window.orbit.servers[action](form);

      if (result.fingerprint) {
        setVerification({
          fingerprint: result.fingerprint,
          changed: result.changed,
        });

        return;
      }

      if (result.error) throw new Error(result.error);

      setVerification(null);

      if (action === 'save') {
        await reload();
        setAdding(false);
        setForm({ ...emptyForm });
        setNotice('Server saved. Open it to view monitoring.');
      } else {
        setNotice(`Connection successful · ${result.data.metrics.os}`);
      }
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }

  async function removeServer() {
    setBusy(true);
    setError('');

    try {
      await request(window.orbit.servers.remove(removeTarget.id));

      await reload();
      setRemoveTarget(null);
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }

  if (selected) {
    return <ServerDashboard key={selected.id} server={selected} onBack={() => setSelected(null)} />;
  }

  return (
    <section>
      <div className="srv-heading">
        <div>
          <h2>Servers</h2>
          <p>Your VPS connections and system health.</p>
        </div>

        <button
          className="srv-add"
          aria-label="Add server"
          title="Add server"
          onClick={() => {
            setForm({ ...emptyForm });
            setVerification(null);
            setNotice('');
            setError('');
            setAdding(true);
          }}
        >
          <Plus size={22} />
        </button>
      </div>

      {!adding && !removeTarget && error && (
        <div className="error" role="alert">
          {error}
        </div>
      )}

      {notice && !adding && (
        <div className="srv-notice" role="status">
          {notice}
        </div>
      )}

      <div className="srv-grid">
        {servers.map((server) => (
          <article className="srv-card" key={server.id}>
            <button className="srv-card-main" onClick={() => setSelected(server)}>
              <Server size={27} />
              <h3>{server.name}</h3>
              <p>
                {server.username}@{server.host}
              </p>
              <span>
                Port {server.port} · {server.authType === 'key' ? 'SSH key' : 'Password'}
              </span>
              <small>Open to check server status →</small>
            </button>

            <button
              className="srv-remove"
              aria-label={`Remove ${server.name}`}
              title="Remove from Orbit"
              onClick={() => {
                setError('');
                setRemoveTarget(server);
              }}
            >
              <Trash2 size={16} />
            </button>
          </article>
        ))}
      </div>

      {!servers.length && (
        <div className="srv-empty">
          <Server size={42} />
          <h3>Connect your first VPS</h3>
          <p>Click + to add your Ubuntu server.</p>
        </div>
      )}

      {adding && (
        <div className="srv-backdrop">
          <section
            className="srv-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="srv-add-title"
          >
            <div className="srv-heading">
              <h2 id="srv-add-title">Add server</h2>

              <button
                className="srv-icon-button"
                aria-label="Close"
                disabled={busy}
                onClick={() => {
                  setAdding(false);
                  setForm({ ...emptyForm });
                  setError('');
                  setNotice('');
                }}
              >
                <X size={20} />
              </button>
            </div>

            {error && (
              <div className="error" role="alert">
                {error}
              </div>
            )}

            {notice && (
              <div className="srv-notice" role="status">
                {notice}
              </div>
            )}

            <form
              onSubmit={(event) => {
                event.preventDefault();
                void connect('save');
              }}
            >
              <fieldset disabled={busy}>
                <label>
                  Server name
                  <input
                    value={form.name}
                    onChange={(e) => change('name', e.target.value)}
                    placeholder="My Ubuntu VPS"
                    maxLength={100}
                    required
                  />
                </label>

                <div className="srv-form-row">
                  <label>
                    IP address or hostname
                    <input
                      value={form.host}
                      onChange={(e) => change('host', e.target.value)}
                      placeholder="Your VPS IP"
                      required
                    />
                  </label>

                  <label>
                    SSH port
                    <input
                      type="number"
                      min={1}
                      max={65535}
                      value={form.port}
                      onChange={(e) => change('port', e.target.value)}
                      required
                    />
                  </label>
                </div>

                <label>
                  SSH username
                  <input
                    value={form.username}
                    onChange={(e) => change('username', e.target.value)}
                    required
                  />
                </label>

                <label>
                  Authentication
                  <select
                    value={form.authType}
                    onChange={(e) => change('authType', e.target.value)}
                  >
                    <option value="password">Password</option>
                    <option value="key">SSH private key</option>
                  </select>
                </label>

                {form.authType === 'password' ? (
                  <label>
                    SSH password
                    <input
                      type="password"
                      autoComplete="off"
                      value={form.password}
                      onChange={(e) => change('password', e.target.value)}
                      required
                    />
                  </label>
                ) : (
                  <>
                    <button type="button" className="secondary" onClick={chooseKey}>
                      <KeyRound size={17} />
                      {form.keyName || 'Choose private key'}
                    </button>

                    <label className="srv-passphrase">
                      Key passphrase, if set
                      <input
                        type="password"
                        autoComplete="off"
                        value={form.passphrase}
                        onChange={(e) => change('passphrase', e.target.value)}
                      />
                    </label>
                  </>
                )}

                {verification && (
                  <div className="srv-verification">
                    <ShieldCheck size={22} />

                    <strong>
                      {verification.changed ? 'SSH fingerprint changed' : 'Verify server identity'}
                    </strong>

                    <code>{verification.fingerprint}</code>

                    <p>Compare this fingerprint with your VPS console before trusting it.</p>

                    <button
                      type="button"
                      className="secondary"
                      onClick={() => {
                        setForm((current) => ({
                          ...current,
                          fingerprint: verification.fingerprint,
                        }));

                        setVerification(null);
                        setNotice('Fingerprint accepted. Test the connection or save.');
                      }}
                    >
                      I verified this fingerprint
                    </button>
                  </div>
                )}

                <div className="srv-form-actions">
                  <button type="button" className="secondary" onClick={() => connect('test')}>
                    Test connection
                  </button>

                  <button className="primary" type="submit">
                    Save server
                  </button>
                </div>
              </fieldset>

              {busy && <p className="srv-hint">Connecting… please wait.</p>}
            </form>
          </section>
        </div>
      )}

      {removeTarget && (
        <div className="srv-backdrop">
          <section
            className="srv-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="srv-remove-title"
          >
            <h2 id="srv-remove-title">Remove server?</h2>

            <p className="srv-hint">
              Remove “{removeTarget.name}” from Orbit? Your VPS and everything installed on it
              remain unchanged.
            </p>

            {error && <div className="error">{error}</div>}

            <div className="srv-form-actions">
              <button
                className="secondary"
                disabled={busy}
                onClick={() => {
                  setRemoveTarget(null);
                  setError('');
                }}
              >
                Cancel
              </button>

              <button className="primary" disabled={busy} onClick={removeServer}>
                {busy ? 'Removing…' : 'Remove from Orbit'}
              </button>
            </div>
          </section>
        </div>
      )}
    </section>
  );
}
