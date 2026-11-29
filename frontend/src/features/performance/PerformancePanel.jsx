import React, { useEffect, useState } from 'react';
import { RefreshCw, Save, Check, X } from 'lucide-react';
import PerformanceApplyPanel from './PerformanceApplyPanel.jsx';

function bytes(value) {
  return Number.isFinite(value) ? `${(value / 1024 ** 3).toFixed(2)} GiB` : '—';
}

export default function PerformancePanel({
  instanceId,
  version,
  settings,
  disabled,
  onSaved,
  onBusyChange,
}) {
  const performance = settings.performance;
  const [workers, setWorkers] = useState(String(performance?.workers ?? 0));
  const [review, setReview] = useState(false);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const [applyActive, setApplyActive] = useState(false);

  useEffect(() => {
    setWorkers(String(settings.performance?.workers ?? 0));
    setReview(false);
    setError('');
  }, [instanceId, settings.revision, settings.performance?.workers]);

  const blocked = disabled || working || applyActive || !performance || performance.maintenance;
  const changed = Number(workers) !== performance?.workers;
  const maximum = Math.min(8, performance?.host?.maxWorkers ?? 8);

  const routeChange =
    performance?.publicDomain && (performance.workers === 0) !== (Number(workers) === 0);

  const canSave = !blocked && changed && !performance.publicDomain && version === '16.0';

  async function operate(save) {
    setWorking(true);
    onBusyChange(true);
    setError('');

    try {
      const result = await (save
        ? window.orbit.servers.saveInstancePerformance({
            id: instanceId,
            workers: Number(workers),
            revision: settings.revision,
          })
        : window.orbit.servers.instanceSettings(instanceId));

      if (result.error) throw new Error(result.error);

      onSaved(result.data);
      setReview(false);
    } catch (err) {
      setError(err.message + ' Reload settings before retrying.');
      setReview(false);
    } finally {
      setWorking(false);
      onBusyChange(false);
    }
  }

  if (!performance) {
    return <p>Reload settings to load performance information.</p>;
  }

  return (
    <section style={{ fontSize: 12 }}>
      <div className="orb-toolbar">
        <strong>Performance</strong>
        <span className="orb-spacer" />

        <button
          className="orb-icon"
          title="Refresh performance"
          aria-label="Refresh performance"
          disabled={disabled || working}
          onClick={() => operate(false)}
        >
          <RefreshCw size={14} />
        </button>

        <button
          className="orb-icon"
          title="Review worker change"
          aria-label="Review worker change"
          disabled={!canSave || review}
          onClick={() => setReview(true)}
        >
          <Save size={14} />
        </button>
      </div>

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      {performance.metricsError && <p className="odoo-warning">{performance.metricsError}</p>}

      {performance.maintenance && (
        <p className="odoo-warning">
          Module maintenance or database recovery is active. Worker changes are blocked.
        </p>
      )}

      {disabled && !working && (
        <p className="odoo-muted">
          Save or reload unsaved configuration edits before changing performance settings.
        </p>
      )}

      <label>
        HTTP workers
        <select
          aria-label="HTTP workers"
          value={workers}
          disabled={blocked || version !== '16.0'}
          style={{ width: 150, fontSize: 12 }}
          onChange={(event) => {
            setWorkers(event.target.value);
            setReview(false);
          }}
        >
          {!Array.from({ length: maximum + 1 }, (_, n) => n).includes(Number(workers)) && (
            <option value={workers}>{workers} — existing</option>
          )}

          {Array.from({ length: maximum + 1 }, (_, n) => (
            <option key={n} value={n}>
              {n === 0 ? '0 — threaded mode' : n}
            </option>
          ))}
        </select>
      </label>

      <p className="odoo-muted">
        Start with the tested value of 2. The maximum is an input limit, not a capacity
        recommendation. Saving does not restart Odoo.
      </p>

      {routeChange && (
        <p className="odoo-warning">
          Switching between zero and nonzero workers requires a coordinated WebSocket proxy update.
          Use Apply and restart below.
        </p>
      )}

      {performance.isolatedRestore && (
        <p className="odoo-muted">Restored test instance: saving keeps cron execution disabled.</p>
      )}

      {performance.publicDomain && version === '16.0' && (
        <PerformanceApplyPanel
          key={instanceId}
          instanceId={instanceId}
          workers={Number(workers)}
          savedWorkers={performance.workers}
          revision={settings.revision}
          disabled={disabled || working || performance.maintenance}
          onBusyChange={onBusyChange}
          onActiveChange={setApplyActive}
          onFinished={async () => {
            if (!disabled) await operate(false);
          }}
        />
      )}

      {review && (
        <div className="odoo-warning">
          Save {performance.workers} → {workers} workers? A configuration backup is created. Restart
          Odoo afterward using its main Restart control.
          <div className="orb-toolbar">
            <button
              className="orb-icon"
              title="Confirm worker save"
              aria-label="Confirm worker save"
              disabled={!canSave}
              onClick={() => operate(true)}
            >
              <Check size={14} />
            </button>

            <button
              className="orb-icon"
              title="Cancel worker change"
              aria-label="Cancel worker change"
              disabled={working}
              onClick={() => setReview(false)}
            >
              <X size={14} />
            </button>
          </div>
        </div>
      )}

      <table className="orb-table" style={{ fontSize: 11 }}>
        <tbody>
          <tr>
            <td>Saved HTTP workers</td>
            <td>{performance.workers}</td>
          </tr>
          <tr>
            <td>Saved cron threads</td>
            <td>{performance.cronThreads}</td>
          </tr>
          <tr>
            <td>Application</td>
            <td>
              {performance.running === undefined
                ? 'Unknown'
                : performance.running
                  ? 'Running'
                  : 'Stopped'}
            </td>
          </tr>
          <tr>
            <td>Container memory</td>
            <td>{performance.memoryUsage || '—'}</td>
          </tr>
          <tr>
            <td>Docker memory limit</td>
            <td>
              {performance.memoryLimitBytes === undefined
                ? '—'
                : performance.memoryLimitBytes
                  ? bytes(performance.memoryLimitBytes)
                  : 'No explicit limit'}
            </td>
          </tr>
          <tr>
            <td>Container CPU</td>
            <td>{performance.cpuUsage || '—'}</td>
          </tr>
          <tr>
            <td>Odoo processes, including master</td>
            <td>{performance.odooProcesses ?? '—'}</td>
          </tr>
          <tr>
            <td>Gevent processes</td>
            <td>{performance.geventProcesses ?? '—'}</td>
          </tr>
          <tr>
            <td>VPS CPUs</td>
            <td>{performance.host?.cpuCount ?? '—'}</td>
          </tr>
          <tr>
            <td>VPS available / total RAM</td>
            <td>
              {bytes(performance.host?.availableBytes)}
              {' / '}
              {bytes(performance.host?.totalBytes)}
            </td>
          </tr>
          <tr>
            <td>VPS swap total</td>
            <td>{bytes(performance.host?.swapTotalBytes)}</td>
          </tr>
          <tr>
            <td>Container started</td>
            <td>
              {performance.startedAt ? new Date(performance.startedAt).toLocaleString() : '—'}
            </td>
          </tr>
        </tbody>
      </table>

      <p className="odoo-muted">
        Saved values may differ from the running configuration until restart. Process counts include
        the master and service processes; they are not an HTTP-worker count. Metrics are sampled
        when you load or refresh.
      </p>
    </section>
  );
}
