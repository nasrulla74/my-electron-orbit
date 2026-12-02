import React, { useEffect, useState } from 'react';

import {
  ArrowLeft,
  RefreshCw,
  Play,
  Square,
  RotateCw,
  LayoutDashboard,
  Settings2,
  Terminal,
  History,
} from 'lucide-react';

import '../../styles/odoo.css';

async function request(promise) {
  const result = await promise;

  if (result.error) {
    throw new Error(result.error);
  }

  return result.data;
}

export default function OdooInstancePage({ instanceId, onBack }) {
  const [data, setData] = useState(null);
  const [tab, setTab] = useState('dashboard');
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [confirmation, setConfirmation] = useState('');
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
        const result = await request(window.orbit.servers.odooDetails(instanceId));

        if (!canceled) {
          setData(result);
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

    // Pause polling while the operator confirms or executes a change.
    if (!busy && !confirmation) {
      refresh();
    }

    return () => {
      canceled = true;
      clearTimeout(timer);
    };
  }, [instanceId, refreshKey, busy, confirmation]);

  async function performAction() {
    const action = confirmation;

    setBusy(true);
    setError('');
    setNotice('');

    try {
      const result = await request(window.orbit.servers.odooAction(instanceId, action));

      setData(result);
      setUpdated(new Date());
      setConfirmation('');

      if (result.live.operationError) {
        setError(result.live.operationError);
      } else {
        setNotice(`${action[0].toUpperCase() + action.slice(1)} command completed.`);
      }
    } catch (error) {
      setError(`${error.message} Refresh the service status before retrying.`);
    } finally {
      setBusy(false);
    }
  }

  const instance = data?.instance;
  const live = data?.live;
  const properties = live?.properties || {};
  const active = properties.ActiveState === 'active';

  const tabs = [
    {
      id: 'dashboard',
      label: 'Overview',
      icon: LayoutDashboard,
    },
    {
      id: 'configuration',
      label: 'Configuration',
      icon: Settings2,
    },
    {
      id: 'logs',
      label: 'Logs',
      icon: Terminal,
    },
    {
      id: 'history',
      label: 'History',
      icon: History,
    },
  ];

  return (
    <section className="orbit-runtime orbit-instance-page">
      {/* Page header */}

      <div className="orbit-instance-heading">
        <div className="orbit-instance-heading-left">
          <button
            className="orbit-runtime-icon"
            title="Back to instances"
            aria-label="Back to instances"
            onClick={onBack}
            disabled={busy}
          >
            <ArrowLeft size={16} />
          </button>

          <div>
            <h2>{instance?.domain || instance?.service || 'Odoo instance'}</h2>

            {instance && (
              <p>
                {instance.server.name} · {instance.service}
              </p>
            )}
          </div>
        </div>

        <div className="orbit-runtime-actions">
          <span className="orbit-runtime-status">
            <span
              className={`orbit-runtime-dot ${
                error || live?.statusError ? 'failed' : active ? 'ready' : ''
              }`}
            />

            {error || live?.statusError ? 'Check failed' : properties.ActiveState || 'Checking...'}
          </span>

          <button
            className="orbit-runtime-icon"
            title="Refresh instance"
            aria-label="Refresh instance"
            disabled={busy || refreshing}
            onClick={() => setRefreshKey((value) => value + 1)}
          >
            <RefreshCw size={15} className={refreshing ? 'animate-spin' : ''} />
          </button>

          <button
            className="orbit-runtime-icon"
            title={active ? 'Stop Odoo' : 'Start Odoo'}
            aria-label={active ? 'Stop Odoo' : 'Start Odoo'}
            disabled={busy || refreshing || !data || Boolean(error) || Boolean(live?.statusError)}
            onClick={() => {
              setError('');
              setConfirmation(active ? 'stop' : 'start');
            }}
          >
            {active ? <Square size={15} /> : <Play size={15} />}
          </button>

          <button
            className="orbit-runtime-icon"
            title="Restart Odoo"
            aria-label="Restart Odoo"
            disabled={busy || refreshing || !data || Boolean(error) || Boolean(live?.statusError)}
            onClick={() => {
              setError('');
              setConfirmation('restart');
            }}
          >
            <RotateCw size={15} />
          </button>
        </div>
      </div>

      {/* Notifications */}

      {!confirmation && error && (
        <div className="error" role="alert">
          {error}
        </div>
      )}

      {notice && (
        <div className="srv-notice" role="status">
          {notice}
        </div>
      )}

      {/* Navigation */}

      <nav className="orbit-instance-tabs" aria-label="Instance sections">
        {tabs.map((item) => {
          const Icon = item.icon;

          return (
            <button
              key={item.id}
              className={tab === item.id ? 'selected' : ''}
              aria-pressed={tab === item.id}
              onClick={() => setTab(item.id)}
            >
              <Icon size={15} />
              {item.label}
            </button>
          );
        })}
      </nav>

      {!data && !error && (
        <div className="orbit-runtime-card orbit-instance-empty">Loading instance...</div>
      )}

      {/* Overview */}

      {data && tab === 'dashboard' && (
        <>
          <div className="orbit-instance-metrics">
            <div className="orbit-runtime-card">
              <span>Service state</span>
              <strong>{properties.ActiveState || 'Unknown'}</strong>
            </div>

            <div className="orbit-runtime-card">
              <span>Odoo version</span>
              <strong>{instance.details?.version || 'Unknown'}</strong>
            </div>

            <div className="orbit-runtime-card">
              <span>Process ID</span>
              <strong>{properties.MainPID || '—'}</strong>
            </div>

            <div className="orbit-runtime-card">
              <span>HTTP port</span>
              <strong>{instance.details?.port || '—'}</strong>
            </div>
          </div>

          <div className="orbit-runtime-card">
            <div className="orbit-runtime-heading">
              <h3>Service information</h3>
            </div>

            {live.statusError && <div className="error">{live.statusError}</div>}

            <div className="orbit-runtime-properties">
              <span>Service</span>
              <strong>{instance.service}</strong>

              <span>Load state</span>
              <strong>{properties.LoadState || 'Unknown'}</strong>

              <span>Current state</span>
              <strong>
                {properties.ActiveState || 'Unknown'}
                {' / '}
                {properties.SubState || 'Unknown'}
              </strong>

              <span>Main process</span>
              <strong>{properties.MainPID || '—'}</strong>

              <span>Service user</span>
              <strong>{properties.User || 'Not reported'}</strong>

              <span>Last result</span>
              <strong>{properties.Result || '—'}</strong>

              <span>Active since</span>
              <strong>{properties.ActiveEnterTimestamp || '—'}</strong>

              <span>Server</span>
              <strong>{instance.server.name}</strong>
            </div>
          </div>

          <p className="orbit-runtime-muted">
            Service information refreshes every 15 seconds. An active service does not necessarily
            mean the Odoo website is healthy.
          </p>
        </>
      )}

      {/* Configuration */}

      {data && tab === 'configuration' && (
        <div className="orbit-runtime-card">
          <div className="orbit-runtime-heading">
            <h3>Instance configuration</h3>
          </div>

          <div className="orbit-runtime-properties">
            <span>Odoo version</span>
            <strong>{instance.details?.version || 'Unknown'}</strong>

            <span>Workers</span>
            <strong>{instance.details?.workers ?? 'Unknown'}</strong>

            <span>HTTP port</span>
            <strong>{instance.details?.port || 'Unknown'}</strong>

            <span>Domain</span>
            <strong>{instance.domain || 'Not configured'}</strong>

            <span>Configuration</span>
            <strong>{instance.details?.configPath || 'Not detected'}</strong>

            <span>Service</span>
            <strong>{instance.service}</strong>
          </div>

          <p className="orbit-runtime-muted">
            Configuration values are from the last registration.
          </p>
        </div>
      )}

      {/* Logs */}

      {data && tab === 'logs' && (
        <div className="orbit-runtime-card">
          <div className="orbit-runtime-heading">
            <div className="orbit-runtime-title">
              <Terminal size={15} />
              <h3>Service logs</h3>
            </div>

            <span className="orbit-runtime-muted">Latest 100 journal entries</span>
          </div>

          {live.logsWarning && <p className="odoo-warning">{live.logsWarning}</p>}

          <pre className="orbit-instance-logs">{live.logs || 'No accessible journal entries.'}</pre>

          <p className="orbit-runtime-muted">
            Refreshed snapshots, not a continuous terminal stream. Logs may contain application
            data.
          </p>
        </div>
      )}

      {/* History */}

      {data && tab === 'history' && (
        <div className="orbit-runtime-card">
          <div className="orbit-runtime-heading">
            <div className="orbit-runtime-title">
              <History size={15} />
              <h3>Operation history</h3>
            </div>

            <span className="orbit-runtime-muted">{data.history.length} records</span>
          </div>

          <div className="orbit-runtime-table-wrapper">
            <table className="orbit-runtime-table">
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Action</th>
                  <th>Status</th>
                  <th>Result</th>
                </tr>
              </thead>

              <tbody>
                {data.history.map((operation) => (
                  <tr key={operation.id}>
                    <td>{new Date(operation.created_at).toLocaleString()}</td>

                    <td>{operation.action}</td>

                    <td>
                      <span className="orbit-runtime-status">
                        <span
                          className={`orbit-runtime-dot ${
                            operation.status === 'completed'
                              ? 'ready'
                              : operation.status === 'failed'
                                ? 'failed'
                                : ''
                          }`}
                        />

                        {operation.status}
                      </span>
                    </td>

                    <td>{operation.message || '—'}</td>
                  </tr>
                ))}

                {!data.history.length && (
                  <tr>
                    <td colSpan={4} className="orbit-runtime-empty">
                      No operations recorded.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Footer */}

      {updated && (
        <div className="orbit-instance-footer">
          <span>
            {refreshing ? 'Refreshing...' : 'Last checked: ' + updated.toLocaleTimeString()}
          </span>
        </div>
      )}

      {/* Confirmation dialog */}

      {confirmation && (
        <div className="srv-backdrop">
          <section
            className="srv-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="odoo-action-title"
          >
            <h2 id="odoo-action-title">
              {confirmation[0].toUpperCase() + confirmation.slice(1)} Odoo?
            </h2>

            <p className="orbit-runtime-muted">
              This will {confirmation} the remote service <strong>{instance?.service}</strong> on{' '}
              {instance?.server.name}.
            </p>

            {confirmation !== 'start' && (
              <p className="odoo-warning">Active users and background jobs may be interrupted.</p>
            )}

            {error && (
              <div className="error" role="alert">
                {error}
              </div>
            )}

            <div className="orbit-runtime-dialog-actions">
              <button
                className="orbit-runtime-button"
                disabled={busy}
                onClick={() => {
                  setConfirmation('');
                  setError('');
                }}
              >
                Cancel
              </button>

              <button
                className="orbit-runtime-button primary-action"
                disabled={busy}
                onClick={performAction}
              >
                {busy ? 'Working...' : `Confirm ${confirmation}`}
              </button>
            </div>
          </section>
        </div>
      )}
    </section>
  );
}
