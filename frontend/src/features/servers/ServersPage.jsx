import React, { useEffect, useState } from 'react';
import { Server, Plus, ArrowLeft, RefreshCw, Trash2, X, KeyRound, ShieldCheck } from 'lucide-react';
import OdooInstancesPanel from '../instances/OdooInstancesPanel.jsx';
import OdooRuntimePanel from '../instances/OdooRuntimePanel.jsx';
import OdooCreatePanel from '../instances/OdooCreatePanel.jsx';
import LocalBackupImportPanel from '../restores/LocalBackupImportPanel.jsx';
import { PageHeader } from '@/components/common/page-header';
import { IconButton } from '@/components/common/icon-button';
import { SplitView } from '@/components/common/split-view';
import { StatusIndicator } from '@/components/common/status-indicator';
import { serverSections } from './server-sections.js';

import ServerDirectory from './ServerDirectory.jsx';
import ServerDetailPanel from './ServerDetailPanel.jsx';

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

function ServerDashboard({ server, onBack, initialSection = 'overview' }) {
  const [metrics, setMetrics] = useState(null);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [updated, setUpdated] = useState(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [section, setSection] = useState(initialSection);

  useEffect(() => {
    if (section !== 'overview') return;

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
      } catch (err) {
        if (!canceled) setError(err.message);
      } finally {
        if (!canceled) {
          setRefreshing(false);
          timer = setTimeout(refresh, 15000);
        }
      }
    }

    void refresh();

    return () => {
      canceled = true;
      clearTimeout(timer);
    };
  }, [server.id, refreshKey, section]);

  return (
    <section className="server-dashboard">
      <PageHeader
        title={server.name}
        description={`${server.username}@${server.host}:${server.port}`}
        actions={
          <>
            <IconButton icon={ArrowLeft} label="Back to servers" onClick={onBack} />

            {section === 'overview' && (
              <IconButton
                icon={RefreshCw}
                label="Refresh server metrics"
                disabled={refreshing}
                onClick={() => setRefreshKey((value) => value + 1)}
              />
            )}
          </>
        }
      />

      {/* Navigation */}

      <div className="server-section-toolbar">
        {serverSections.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            aria-pressed={section === id}
            onClick={() => setSection(id)}
          >
            <Icon size={15} />
            {label}
          </button>
        ))}
      </div>

      {/* Server overview */}

      {section === 'overview' && (
        <>
          <div className="server-dashboard-status">
            <StatusIndicator
              label={
                error ? 'Disconnected' : refreshing ? 'Checking' : metrics ? 'Connected' : 'Waiting'
              }
              tone={error ? 'danger' : refreshing ? 'info' : metrics ? 'success' : 'neutral'}
            />

            {updated && (
              <span className="text-xs text-muted-foreground">
                Last checked: {updated.toLocaleTimeString()}
              </span>
            )}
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
                <Metric
                  label="CPU"
                  percent={metrics.cpuPercent}
                  detail={`${metrics.cpuPercent}%`}
                />

                <Metric
                  label="Memory"
                  percent={
                    metrics.memoryTotal > 0 ? (metrics.memoryUsed / metrics.memoryTotal) * 100 : 0
                  }
                  detail={`${size(metrics.memoryUsed)} / ${size(metrics.memoryTotal)}`}
                />

                <Metric
                  label="Disk — root filesystem"
                  percent={metrics.diskTotal > 0 ? (metrics.diskUsed / metrics.diskTotal) * 100 : 0}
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
        </>
      )}

      {/* Management sections */}

      <div hidden={section !== 'deployments'}>
        <OdooRuntimePanel serverId={server.id} />
      </div>

      <div hidden={section !== 'containers'}>
        <OdooCreatePanel serverId={server.id} />
      </div>

      <div hidden={section !== 'backups'}>
        <LocalBackupImportPanel key={server.id} serverId={server.id} />
      </div>

      <div hidden={section !== 'instances'}>
        <OdooInstancesPanel serverId={server.id} />
      </div>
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
  const [previewId, setPreviewId] = useState(null);

  const preview = servers.find((server) => server.id === previewId);
  const [workspaceSection, setWorkspaceSection] = useState('overview');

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
    return (
      <ServerDashboard
        key={selected.id}
        server={selected}
        initialSection={workspaceSection}
        onBack={() => setSelected(null)}
      />
    );
  }

  return (
    <section className="server-workspace">
      <PageHeader
        title="Servers"
        description="Manage server connections and infrastructure."
        actions={
          <>
            <IconButton
              icon={RefreshCw}
              label="Refresh server directory"
              disabled={busy}
              onClick={() => {
                reload().catch((err) => setError(err.message));
              }}
            />

            <IconButton
              icon={Plus}
              label="Add server"
              variant="outline"
              disabled={busy}
              onClick={() => {
                setForm({ ...emptyForm });
                setVerification(null);
                setNotice('');
                setError('');
                setAdding(true);
              }}
            />
          </>
        }
      />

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

      <SplitView
        details={
          preview ? (
            <ServerDetailPanel
              key={preview.id}
              server={preview}
              busy={busy}
              onClose={() => setPreviewId(null)}
              onOpen={(server, section) => {
                setWorkspaceSection(section);
                setSelected(server);
              }}
              onRemove={(server) => {
                setError('');
                setRemoveTarget(server);
              }}
            />
          ) : undefined
        }
      >
        <ServerDirectory
          servers={servers}
          selectedId={previewId}
          busy={busy}
          onSelect={(server) => setPreviewId(server.id)}
        />
      </SplitView>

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

              <IconButton
                icon={X}
                label="Close dialog"
                disabled={busy}
                onClick={() => {
                  setAdding(false);
                  setForm({ ...emptyForm });
                  setVerification(null);
                  setError('');
                  setNotice('');
                }}
              />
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
