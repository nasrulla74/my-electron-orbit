import React, { useEffect, useRef, useState } from 'react';
import { RefreshCw, Play, Check, X, RotateCcw } from 'lucide-react';

async function request(promise) {
  const result = await promise;
  if (result.error) throw new Error(result.error);
  return result.data;
}

export default function PerformanceApplyPanel({
  instanceId,
  workers,
  savedWorkers,
  revision,
  disabled,
  onBusyChange,
  onActiveChange,
  onFinished,
}) {
  const [data, setData] = useState({ jobs: [], recovery: {} });
  const [loaded, setLoaded] = useState(false);
  const [sending, setSending] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const [review, setReview] = useState('');
  const [approved, setApproved] = useState(false);
  const [refresh, setRefresh] = useState(0);

  const watched = useRef(new Set());
  const notified = useRef(new Set());
  const finish = useRef(onFinished);
  finish.current = onFinished;

  useEffect(() => {
    let stopped = false;
    let timer;

    async function poll() {
      if (document.hidden) {
        timer = setTimeout(poll, 5000);
        return;
      }

      try {
        const result = await request(window.orbit.servers.instancePerformanceJobs(instanceId));

        if (stopped) return;

        setData(result);
        setLoaded(true);
        setLoadError('');

        for (const job of result.jobs) {
          if (['queued', 'running'].includes(job.state)) {
            watched.current.add(job.id);
          } else if (watched.current.has(job.id) && !notified.current.has(job.id)) {
            notified.current.add(job.id);
            await finish.current?.();
          }
        }
      } catch (err) {
        if (!stopped) setLoadError(err.message);
      } finally {
        if (!stopped) timer = setTimeout(poll, 5000);
      }
    }

    if (!sending) poll();

    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [instanceId, refresh, sending]);

  useEffect(() => {
    setReview('');
    setApproved(false);
  }, [workers, revision]);

  const active = sending || data.jobs.some((job) => ['queued', 'running'].includes(job.state));

  const recoveryJob = data.jobs.find((job) => job.needsRecovery);
  const recovery = Boolean(data.recovery?.jobId || recoveryJob);

  useEffect(() => {
    onActiveChange(active || recovery);
  }, [active, recovery, onActiveChange]);

  const ready = loaded && !disabled && !active && !loadError && !error;

  const canApply =
    ready &&
    !recovery &&
    workers !== savedWorkers &&
    Number.isInteger(workers) &&
    workers >= 0 &&
    workers <= 8;

  const canRecover = ready && Boolean(recoveryJob);

  async function submit(mode) {
    setSending(true);
    onBusyChange(true);
    setError('');

    try {
      const result = await request(
        mode === 'recover'
          ? window.orbit.servers.recoverInstancePerformance({
              id: instanceId,
              jobId: recoveryJob.id,
              reviewed: true,
            })
          : window.orbit.servers.applyInstancePerformance({
              id: instanceId,
              workers,
              revision,
              reviewed: true,
            }),
      );

      watched.current.add(result.id);
      notified.current.delete(result.id);

      setData((current) => ({
        ...current,
        jobs: [
          {
            id: result.id,
            workers: mode === 'recover' ? recoveryJob.workers : workers,
            state: 'queued',
            phase: result.message,
            createdAt: Date.now() / 1000,
          },
          ...current.jobs.filter((job) => job.id !== result.id),
        ],
      }));

      setRefresh((value) => value + 1);
    } catch (err) {
      setError(err.message + ' Refresh apply history before retrying.');
    } finally {
      setReview('');
      setApproved(false);
      setSending(false);
      onBusyChange(false);
    }
  }

  return (
    <section style={{ margin: '12px 0', fontSize: 11 }}>
      <div className="orb-toolbar">
        <strong>Apply and restart</strong>
        <span className="orb-spacer" />

        <button
          className="orb-icon"
          title="Refresh apply history"
          aria-label="Refresh apply history"
          disabled={sending}
          onClick={() => {
            setError('');
            setRefresh((value) => value + 1);
          }}
        >
          <RefreshCw size={14} />
        </button>

        <button
          className="orb-icon"
          title="Review coordinated apply"
          aria-label="Review coordinated apply"
          disabled={!canApply || Boolean(review)}
          onClick={() => {
            setReview('apply');
            setApproved(false);
          }}
        >
          <Play size={14} />
        </button>

        {recoveryJob && (
          <button
            className="orb-icon"
            title="Review previous-settings recovery"
            aria-label="Review previous-settings recovery"
            disabled={!canRecover || Boolean(review)}
            onClick={() => {
              setReview('recover');
              setApproved(false);
            }}
          >
            <RotateCcw size={14} />
          </button>
        )}
      </div>

      <p className="odoo-muted">
        Runs on the VPS independently of Orbit. Configuration and route backups are private to the
        operation. This action restarts Odoo.
      </p>

      {(error || loadError) && (
        <p className="error" role="alert">
          {error || loadError}
        </p>
      )}

      {active && (
        <p className="odoo-warning">
          Performance apply or recovery is running. Wait for its final result; do not restart Odoo
          manually.
        </p>
      )}

      {recovery && !active && (
        <p className="odoo-warning">
          Previous settings could not be fully verified. New applies are blocked. Review the failed
          job before retrying recovery.
        </p>
      )}

      {review && (
        <div className="odoo-warning">
          <p>
            {review === 'recover'
              ? 'Restore this operation’s previous configuration and HTTPS route, restart Odoo, and verify origin login.'
              : `Apply ${savedWorkers} → ${workers} workers, update the HTTPS WebSocket route, restart Odoo, and verify origin login. If applying fails, Orbit attempts to restore the previous settings.`}
          </p>

          <label style={{ display: 'flex', gap: 8 }}>
            <input
              type="checkbox"
              style={{ width: 'auto' }}
              checked={approved}
              disabled={sending}
              onChange={(event) => setApproved(event.target.checked)}
            />
            I approve Odoo downtime and this configuration operation.
          </label>

          <div className="orb-toolbar">
            <button
              className="orb-icon"
              title="Confirm coordinated operation"
              aria-label="Confirm coordinated operation"
              disabled={!approved || (review === 'recover' ? !canRecover : !canApply)}
              onClick={() => submit(review)}
            >
              <Check size={14} />
            </button>

            <button
              className="orb-icon"
              title="Cancel coordinated operation"
              aria-label="Cancel coordinated operation"
              disabled={sending}
              onClick={() => {
                setReview('');
                setApproved(false);
              }}
            >
              <X size={14} />
            </button>
          </div>
        </div>
      )}

      {loaded && !data.jobs.length && <p className="odoo-muted">No coordinated apply jobs yet.</p>}

      {data.jobs.map((job, index) => (
        <details key={job.id} open={index === 0} style={{ marginTop: 8 }}>
          <summary>
            {new Date(job.createdAt * 1000).toLocaleString()}
            {' · '}
            {job.state}
            {' · '}requested workers: {job.workers}
          </summary>

          <p>{job.phase}</p>

          {job.error && <p className="error">{job.error}</p>}

          {job.state === 'completed' && (
            <p className="srv-notice">
              Workers and route applied; origin TLS login verified. Check browser WebSocket
              functionality.
            </p>
          )}

          {job.restored && (
            <p className="srv-notice">
              Previous configuration and route restored; origin login verified. The requested apply
              did not complete.
            </p>
          )}

          {job.needsRecovery && (
            <p className="odoo-warning">
              Recovery needs attention. Keep this operation and its private recovery files.
            </p>
          )}

          <p>
            Job: <code>{job.id}</code>
          </p>
        </details>
      ))}
    </section>
  );
}
