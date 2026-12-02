import React, { useEffect, useState } from 'react';

import {
  ArrowLeft,
  RefreshCw,
  Play,
  Square,
  RotateCw,
  ExternalLink,
  Unplug,
  Trash2,
  X,
  Check,
  LayoutDashboard,
  Terminal,
  Settings2,
  Puzzle,
  Package,
  Globe,
  DatabaseBackup,
  ArchiveRestore,
  History,
} from 'lucide-react';

import InstanceSettingsPanel from '../settings/InstanceSettingsPanel.jsx';
import RecoveryWorkspace, { IconButton } from '../recovery/RecoveryWorkspace.jsx';

import DeleteInstanceDialog from './DeleteInstanceDialog.jsx';
import DomainPanel from '../domains/DomainPanel.jsx';
import AddonsPanel from '../addons/AddonsPanel.jsx';
import ModuleUpgradePanel from '../addons/ModuleUpgradePanel.jsx';

import '../../styles/odoo.css';
import '../../styles/recovery-workspace.css';

async function request(promise) {
  const result = await promise;

  if (result.error) throw new Error(result.error);

  return result.data;
}

export default function ContainerInstancePage({ instanceId, onBack }) {
  const [data, setData] = useState(null);
  const [tab, setTab] = useState('dashboard');

  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [confirmation, setConfirmation] = useState('');
  const [deleting, setDeleting] = useState(false);

  const [refreshKey, setRefreshKey] = useState(0);
  const [logsType, setLogsType] = useState('odoo');

  useEffect(() => {
    let stopped = false;
    let timer;

    async function poll() {
      if (document.hidden) {
        timer = setTimeout(poll, 15000);
        return;
      }

      setRefreshing(true);

      try {
        const result = await request(window.orbit.servers.containerDetails(instanceId));

        if (!stopped) {
          setData(result);
          setError('');
        }
      } catch (err) {
        if (!stopped) setError(err.message);
      } finally {
        if (!stopped) {
          setRefreshing(false);
          timer = setTimeout(poll, 15000);
        }
      }
    }

    if (!busy && !confirmation && !deleting) poll();

    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [instanceId, busy, confirmation, deleting, refreshKey]);

  const instance = data?.instance;
  const live = data?.live;

  const archived = ['deleted', 'deleting', 'deletion-unknown'].includes(instance?.status);

  const disabled = busy || refreshing || !data || archived || Boolean(error);

  const running = live?.application?.running;

  async function operate(action) {
    setBusy(true);
    setNotice('');
    setError('');

    try {
      if (action === 'open' || action === 'close') {
        const method = action === 'open' ? 'openOdoo' : 'closeOdoo';

        await request(window.orbit.servers[method](instanceId));

        setNotice(
          action === 'open'
            ? 'Odoo opened through a private SSH tunnel. ' + 'Keep Orbit running.'
            : 'SSH tunnel closed. Odoo remains running.',
        );
      } else {
        const result = await request(window.orbit.servers.containerAction(instanceId, action));

        setData(result);

        if (result.live.operationError) {
          throw new Error(result.live.operationError);
        }

        setNotice('Command completed. Review the current state below.');
      }

      setConfirmation('');
    } catch (err) {
      setError(err.message + ' Refresh status before retrying.');
    } finally {
      setBusy(false);
    }
  }

  const tabIcons = {
    dashboard: LayoutDashboard,
    logs: Terminal,
    settings: Settings2,
    addons: Puzzle,
    modules: Package,
    domain: Globe,
    backups: DatabaseBackup,
    restores: ArchiveRestore,
    history: History,
  };

  const tabs = archived
    ? ['dashboard', 'backups', 'restores', 'history']
    : [
        'dashboard',
        'logs',
        'settings',
        'addons',
        'modules',
        'domain',
        'backups',
        'restores',
        'history',
      ];

  return (
    <section className="orb-instance orbit-runtime orbit-instance-page orbit-container-page">
      <div className="orbit-instance-heading">
        <div className="orbit-instance-heading-left">
          <button
            className="orbit-runtime-icon"
            title="Back to instances"
            aria-label="Back to instances"
            onClick={onBack}
            disabled={busy || deleting}
          >
            <ArrowLeft size={15} />
          </button>

          <div>
            <h2>{instance?.name || 'Odoo instance'}</h2>

            <p>{instance ? `Odoo ${instance.version} · ${instance.serverName}` : 'Loading...'}</p>
          </div>
        </div>

        <div className="orb-actions">
          <IconButton
            label="Refresh instance"
            disabled={busy || refreshing || deleting}
            onClick={() => setRefreshKey((key) => key + 1)}
          >
            <RefreshCw size={15} />
          </IconButton>

          <IconButton
            label="Open Odoo in browser"
            disabled={disabled || !running}
            onClick={() => operate('open')}
          >
            <ExternalLink size={15} />
          </IconButton>

          <IconButton
            label="Close SSH tunnel"
            disabled={busy || !data || archived}
            onClick={() => operate('close')}
          >
            <Unplug size={15} />
          </IconButton>

          <IconButton
            label={running ? 'Stop Odoo' : 'Start Odoo'}
            disabled={disabled}
            onClick={() => setConfirmation(running ? 'stop' : 'start')}
          >
            {running ? <Square size={14} /> : <Play size={14} />}
          </IconButton>

          <IconButton
            label="Restart Odoo"
            disabled={disabled}
            onClick={() => setConfirmation('restart')}
          >
            <RotateCw size={15} />
          </IconButton>

          <IconButton
            label="Delete instance"
            disabled={busy || !instance || instance.status === 'deleted'}
            onClick={() => setDeleting(true)}
          >
            <Trash2 size={15} />
          </IconButton>
        </div>
      </div>

      {archived && (
        <p className="orb-notice">
          {instance.status === 'deleted'
            ? 'Instance deleted. Preserved backups and ' + 'restore history remain available.'
            : 'Deletion needs review. Use the trash icon ' + 'to inspect remaining resources.'}
        </p>
      )}

      {error && (
        <div className="error" role="alert">
          {error}
        </div>
      )}

      {notice && (
        <div className="orb-notice" role="status">
          {notice}
        </div>
      )}

      <nav className="orbit-instance-tabs" aria-label="Container instance sections">
        {tabs.map((name) => {
          const Icon = tabIcons[name];

          return (
            <button
              key={name}
              className={tab === name ? 'selected' : ''}
              aria-pressed={tab === name}
              onClick={() => setTab(name)}
            >
              <Icon size={15} />

              {name === 'dashboard' ? 'Overview' : name[0].toUpperCase() + name.slice(1)}
            </button>
          );
        })}
      </nav>

      {data && tab === 'dashboard' && (
        <>
          <div className="orbit-instance-metrics">
            <div className="orbit-runtime-card">
              <span>Odoo</span>
              <strong>{live.application?.status || 'Unknown'}</strong>
            </div>

            <div className="orbit-runtime-card">
              <span>PostgreSQL</span>
              <strong>{live.database?.status || 'Unknown'}</strong>
            </div>

            <div className="orbit-runtime-card">
              <span>Application health</span>
              <strong>
                {archived ? 'Removed' : live.health?.ok ? 'Healthy' : 'Not responding'}
              </strong>
            </div>

            <div className="orbit-runtime-card">
              <span>Odoo version</span>
              <strong>{instance.version || '—'}</strong>
            </div>
          </div>

          <div className="orbit-runtime-card">
            <div className="orbit-runtime-heading">
              <h3>Instance information</h3>

              <span className="orbit-runtime-status">
                <span className={`orbit-runtime-dot ${running ? 'ready' : ''}`} />

                {archived ? 'Archived' : running ? 'Running' : 'Stopped'}
              </span>
            </div>

            <div className="orbit-runtime-properties">
              <span>Instance name</span>
              <strong>{instance.name}</strong>

              <span>Odoo version</span>
              <strong>{instance.version || '—'}</strong>

              <span>Local HTTP</span>
              <strong>{instance.httpPort ? `127.0.0.1:${instance.httpPort}` : '—'}</strong>

              <span>Administrator</span>
              <strong>{instance.adminLogin || '—'}</strong>

              <span>Started</span>
              <strong>{live.application?.startedAt || '—'}</strong>

              <span>Last exit code</span>
              <strong>{live.application?.exitCode ?? '—'}</strong>

              <span>Image digest</span>
              <strong>{instance.imageDigest || '—'}</strong>
            </div>

            {live.application?.error && (
              <div className="error" role="alert">
                {live.application.error}
              </div>
            )}
          </div>
        </>
      )}
      {data && tab === 'logs' && !archived && (
        <div className="orbit-runtime-card">
          <div className="orbit-runtime-heading">
            <div className="orbit-runtime-title">
              <Terminal size={15} />
              <h3>Container logs</h3>
            </div>

            <div className="orbit-log-switch">
              <button
                className={logsType === 'odoo' ? 'selected' : ''}
                onClick={() => setLogsType('odoo')}
              >
                Odoo
              </button>

              <button
                className={logsType === 'postgres' ? 'selected' : ''}
                onClick={() => setLogsType('postgres')}
              >
                PostgreSQL
              </button>
            </div>
          </div>

          {(logsType === 'odoo' ? live.logsError : live.databaseLogsError) && (
            <div className="error" role="alert">
              {logsType === 'odoo' ? live.logsError : live.databaseLogsError}
            </div>
          )}

          <pre className="orbit-instance-logs">
            {(logsType === 'odoo' ? live.logs : live.databaseLogs) || 'No log output.'}
          </pre>

          <p className="orbit-runtime-muted">Automatically refreshed every 15 seconds.</p>
        </div>
      )}

      {data && tab === 'domain' && !archived && (
        <DomainPanel key={instanceId} instanceId={instanceId} />
      )}

      {data && tab === 'addons' && !archived && (
        <AddonsPanel key={instanceId} instanceId={instanceId} version={instance.version} />
      )}

      {data && tab === 'modules' && !archived && (
        <ModuleUpgradePanel key={instanceId} instanceId={instanceId} version={instance.version} />
      )}

      {data && tab === 'settings' && !archived && (
        <InstanceSettingsPanel instanceId={instanceId} version={instance.version} />
      )}

      {data && ['backups', 'restores'].includes(tab) && (
        <RecoveryWorkspace
          key={instanceId}
          instanceId={instanceId}
          instanceName={instance.name}
          version={instance.version}
          view={tab}
          onViewChange={setTab}
          archived={archived}
        />
      )}

      {data && tab === 'history' && (
        <div className="srv-panel odoo-table-wrap">
          <table className="odoo-table">
            <thead>
              <tr>
                <th>Time</th>
                <th>Action</th>
                <th>Result</th>
              </tr>
            </thead>

            <tbody>
              {(data.history || []).map((row, index) => (
                <tr key={index}>
                  <td>{new Date(row.createdAt).toLocaleString()}</td>

                  <td>{row.action}</td>

                  <td>
                    {row.status}
                    <small>{row.message}</small>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          {!data.history?.length && <p className="odoo-muted">No actions recorded.</p>}
        </div>
      )}

      {deleting && instance && (
        <DeleteInstanceDialog
          instance={instance}
          onClose={() => {
            setDeleting(false);
            setRefreshKey((key) => key + 1);
          }}
          onDeleted={onBack}
        />
      )}

      {confirmation && (
        <div className="srv-backdrop">
          <section
            className="srv-modal orb-delete"
            role="dialog"
            aria-modal="true"
            aria-labelledby="operation-title"
          >
            <h2 id="operation-title">Confirm {confirmation}</h2>

            <p>Instance: {instance?.name}</p>

            {confirmation !== 'start' && (
              <p className="odoo-warning">Active users and background jobs may be interrupted.</p>
            )}

            {error && <div className="error">{error}</div>}

            <div className="orb-actions">
              <IconButton label="Cancel action" disabled={busy} onClick={() => setConfirmation('')}>
                <X size={16} />
              </IconButton>

              <IconButton
                label={`Confirm ${confirmation}`}
                disabled={busy || Boolean(error)}
                onClick={() => operate(confirmation)}
              >
                <Check size={16} />
              </IconButton>
            </div>
          </section>
        </div>
      )}
    </section>
  );
}
