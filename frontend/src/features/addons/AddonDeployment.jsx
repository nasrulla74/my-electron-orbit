import React, { useEffect, useRef, useState } from 'react';
import { Upload, RotateCcw, RefreshCw } from 'lucide-react';

async function request(promise) {
  const result = await promise;
  if (result.error) throw new Error(result.error);
  return result.data;
}

export default function AddonDeployment({ instanceId, revision, version, onDeployed }) {
  const [jobs, setJobs] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [reviewed, setReviewed] = useState(false);
  const [rollbackTest, setRollbackTest] = useState(false);
  const [key, setKey] = useState(0);
  const completed = useRef(new Set());
  const firstPoll = useRef(true);
  const notify = useRef(onDeployed);
  notify.current = onDeployed;

  useEffect(() => {
    setReviewed(false);
    setRollbackTest(false);
  }, [revision?.name, revision?.currentCommit, revision?.latestCommit]);

  useEffect(() => {
    let stopped = false,
      timer;

    async function poll() {
      if (document.hidden) {
        timer = setTimeout(poll, 5000);
        return;
      }
      try {
        const rows = await request(window.orbit.servers.addonDeployments(instanceId));
        if (stopped) return;

        setJobs(rows);
        setLoaded(true);
        setLoadError('');

        if (firstPoll.current) {
          rows
            .filter((job) => job.kind !== 'module_upgrade' && job.state === 'completed')
            .forEach((job) => completed.current.add(job.id));
          firstPoll.current = false;
        }

        for (const job of rows) {
          if (
            job.kind !== 'module_upgrade' &&
            job.state === 'completed' &&
            !completed.current.has(job.id)
          ) {
            completed.current.add(job.id);
            await notify.current?.();
          }
        }
      } catch (err) {
        if (!stopped) setLoadError(err.message);
      } finally {
        if (!stopped) timer = setTimeout(poll, 5000);
      }
    }

    if (!busy) poll();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [instanceId, busy, key]);

  const active = busy || jobs.some((job) => ['queued', 'running'].includes(job.state));
  const recovery = jobs.find((job) => job.needsRecovery);
  const canDeploy =
    loaded &&
    !jobs.some((job) => job.databaseRestoreRequired) &&
    !active &&
    !error &&
    !loadError &&
    !recovery &&
    ['16.0', '17.0', '18.0', '19.0', '20.0'].includes(version) &&
    revision?.different &&
    typeof revision.changeCount === 'number' &&
    !revision.previewError &&
    revision.localChanges === false &&
    revision.localCommit === revision.currentCommit;

  useEffect(() => {
    setReviewed(false);
  }, [recovery?.id]);

  async function operate(recover = false) {
    setBusy(true);
    setError('');
    try {
      await request(
        recover
          ? window.orbit.servers.recoverAddonDeployment({
              id: instanceId,
              jobId: recovery.id,
              reviewed: true,
            })
          : window.orbit.servers.deployAddonRevision({
              id: instanceId,
              name: revision.name,
              previous: revision.currentCommit,
              target: revision.latestCommit,
              reviewed: true,
              rollbackTest,
            }),
      );

      setReviewed(false);
      setKey((value) => value + 1);
    } catch (err) {
      setError(err.message + ' Refresh deployment status before retrying.');
    } finally {
      setReviewed(false);
      setRollbackTest(false);
      setBusy(false);
    }
  }

  return (
    <section
      style={{
        padding: 12,
        borderTop: '1px solid #3e334a',
      }}
    >
      <div className="orb-toolbar">
        <strong>Deployments</strong>
        <span className="orb-spacer" />

        <button
          className="orb-icon"
          title="Refresh deployments"
          aria-label="Refresh deployments"
          disabled={busy}
          onClick={() => {
            setError('');
            setKey((value) => value + 1);
          }}
        >
          <RefreshCw size={14} />
        </button>

        <button
          className="orb-icon"
          title="Backup and deploy reviewed commit"
          aria-label="Backup and deploy reviewed commit"
          disabled={!canDeploy || !reviewed}
          onClick={() => operate()}
        >
          <Upload size={15} />
        </button>
      </div>

      {(error || loadError) && <div className="error">{error || loadError}</div>}

      {revision?.different && !recovery && (
        <label style={{ display: 'flex', gap: 8, fontSize: 11 }}>
          <input
            type="checkbox"
            style={{ width: 'auto' }}
            checked={reviewed}
            disabled={active}
            onChange={(event) => setReviewed(event.target.checked)}
          />
          Deploy {revision.name}: I reviewed this commit and approve a fresh backup and Odoo
          downtime (including the maintenance backup on Odoo 17–20). Module upgrades remain separate; I will verify business workflows.
        </label>
      )}

      {recovery && (
        <div className="odoo-warning">
          Previous code recovery is needed. Database writes will not be reversed.
          <label style={{ display: 'flex', gap: 8 }}>
            <input
              type="checkbox"
              style={{ width: 'auto' }}
              checked={reviewed}
              disabled={active}
              onChange={(event) => setReviewed(event.target.checked)}
            />
            Restore previous code/configuration and restart this Odoo instance
          </label>
          <button
            className="orb-icon"
            title="Recover previous code"
            aria-label="Recover previous code"
            disabled={active || !reviewed}
            onClick={() => operate(true)}
          >
            <RotateCcw size={15} />
          </button>
        </div>
      )}

      {revision?.different && !recovery && (
        <label
          style={{
            display: 'flex',
            gap: 8,
            fontSize: 11,
            marginTop: 8,
          }}
        >
          <input
            type="checkbox"
            style={{ width: 'auto' }}
            checked={rollbackTest}
            disabled={active}
            onChange={(event) => {
              setRollbackTest(event.target.checked);
              setReviewed(false);
            }}
          />
          Test only: simulate a failed health check after deployment and roll back. Use a disposable
          instance. A fresh backup and Odoo restarts still occur.
        </label>
      )}

      {!revision && (
        <p className="odoo-muted">Check a repository revision to prepare deployment.</p>
      )}

      {jobs
        .filter((job) => job.kind !== 'module_upgrade')
        .map((job) => (
          <details key={job.id} style={{ fontSize: 11, marginTop: 10 }}>
            <summary>
              {job.name} · {job.rollbackTest ? 'Rollback test · ' : ''}
              {job.state} · {job.phase}
            </summary>

            {job.rollbackTestTriggered &&
              job.rolledBack &&
              job.rollbackVerified &&
              !job.needsRecovery && (
                <p className="srv-notice">
                  Rollback test passed. Previous commit, source files and configuration verified;
                  Odoo login passed. Restored commit: <code>{job.rollbackCommit}</code>
                </p>
              )}

            {job.error && <p className="error">{job.error}</p>}

            {job.rolledBack && (
              <p className="srv-notice">
                Previous code/configuration restored. Database writes were not reversed.
              </p>
            )}

            {job.backupId && (
              <p>
                Pre-deployment backup: <code>{job.backupId}</code> — available in Backups.
              </p>
            )}
          </details>
        ))}
    </section>
  );
}
