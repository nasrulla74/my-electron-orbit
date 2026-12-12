import React, { useEffect, useRef, useState } from 'react';
import { Plus, Play, RefreshCw, X } from 'lucide-react';

async function request(promise) {
  const result = await promise;
  if (result.error) throw new Error(result.error);
  return result.data;
}

export default function LocalBackupRestorePanel({ record }) {
  const [jobs, setJobs] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [open, setOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [login, setLogin] = useState('admin');
  const [password, setPassword] = useState('');
  const [master, setMaster] = useState('');
  const [restoreMode, setRestoreMode] = useState('neutralized');
  const [reviewed, setReviewed] = useState(false);
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const mounted = useRef(false);

  const capable =
    record.state === 'ready' &&
    record.inspection?.format === 'orbit' &&
    ['16.0', '17.0', '18.0', '19.0', '20.0'].includes(record.inspection?.version);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    let stopped = false;
    let timer;

    async function poll() {
      if (document.hidden) {
        timer = setTimeout(poll, 5000);
        return;
      }

      try {
        const result = await request(window.orbit.servers.localBackupRestores(record.id));

        if (!stopped) {
          setJobs(result);
          setLoaded(true);
          setLoadError('');
        }
      } catch (err) {
        if (!stopped) setLoadError(err.message);
      } finally {
        if (!stopped) timer = setTimeout(poll, 5000);
      }
    }

    if (capable && !creating) poll();

    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [record.id, capable, creating, refresh]);

  const active =
    creating || jobs.some((job) => ['queued', 'running', 'unknown'].includes(job.state));

  const valid =
    /^[a-z][a-z0-9-]{2,39}$/.test(name.trim()) &&
    login.trim().length > 0 &&
    login.trim().length <= 150 &&
    !/[\r\n]/.test(login) &&
    password.length >= 12 &&
    password.length <= 200 &&
    /^[A-Za-z0-9!@$^*_=+.-]{12,200}$/.test(master);

  const canCreate = capable && loaded && !active && !error && !loadError && valid && reviewed;

  const change = (setter) => (event) => {
    setter(event.target.value);
    setReviewed(false);
  };

  async function create(event) {
    event.preventDefault();
    if (!canCreate) return;

    setCreating(true);
    setError('');

    try {
      const result = await request(
        window.orbit.servers.startLocalBackupRestore({
          id: record.id,
          name: name.trim(),
          adminLogin: login.trim(),
          adminPassword: password,
          masterPassword: master,
          restoreMode,
          reviewed: true,
        }),
      );

      if (!mounted.current) return;

      setJobs((current) => [
        {
          targetId: result.targetId,
          name: name.trim(),
          state: 'queued',
          restoreMode,
          phase: 'Restore queued',
          error: '',
        },
        ...current,
      ]);

      setOpen(false);
      setName('');
    } catch (err) {
      if (mounted.current) {
        setError(err.message + ' Refresh restore history before retrying; a job may have started.');
      }
    } finally {
      if (mounted.current) {
        setCreating(false);
        setPassword('');
        setMaster('');
        setReviewed(false);
        setRefresh((value) => value + 1);
      }
    }
  }

  if (!capable) {
    return (
      <p className="odoo-muted">
        Creating a new instance requires a verified Orbit backup from Odoo 16.0 through 20.0.
        Standard Odoo ZIPs use a separate preparation flow.
      </p>
    );
  }

  return (
    <section
      style={{
        marginTop: 16,
        borderTop: '1px solid #3e334a',
        paddingTop: 8,
      }}
    >
      <div className="orb-toolbar">
        <strong>Restore as new instance</strong>
        <span className="orb-spacer" />

        <button
          type="button"
          className="orb-icon"
          title="Refresh imported restores"
          aria-label="Refresh imported restores"
          disabled={creating}
          onClick={() => {
            setError('');
            setRefresh((value) => value + 1);
          }}
        >
          <RefreshCw size={14} />
        </button>

        <button
          type="button"
          className="orb-icon"
          title="Create instance from import"
          aria-label="Create instance from import"
          disabled={!loaded || active || Boolean(loadError)}
          onClick={() => {
            setOpen(true);
            setRestoreMode('neutralized');
            setError('');
            setReviewed(false);
          }}
        >
          <Plus size={14} />
        </button>
      </div>

      {(error || loadError) && (
        <p className="error" role="alert">
          {error || loadError}
        </p>
      )}

      {active && (
        <p className="odoo-warning">
          A restore is running or its status is unconfirmed. Check its result before starting
          another.
        </p>
      )}

      {open && (
        <form onSubmit={create}>
          <label>
            New instance name
            <input
              aria-label="New instance name"
              value={name}
              onChange={change(setName)}
              disabled={active}
              placeholder="local-restore-01"
              minLength={3}
              maxLength={40}
              required
            />
          </label>

          <label>
            Administrator login
            <input
              aria-label="Administrator login"
              value={login}
              onChange={change(setLogin)}
              disabled={active}
              maxLength={150}
              autoComplete="off"
              required
            />
          </label>

          <label>
            New administrator password
            <input
              aria-label="New administrator password"
              type="password"
              value={password}
              onChange={change(setPassword)}
              disabled={active}
              minLength={12}
              maxLength={200}
              autoComplete="new-password"
              required
            />
          </label>

          <label>
            New database-manager master password
            <input
              aria-label="New database-manager master password"
              type="password"
              value={master}
              onChange={change(setMaster)}
              disabled={active}
              minLength={12}
              maxLength={200}
              autoComplete="new-password"
              required
            />
          </label>

          <p className="odoo-muted">Master password: letters, numbers, or ! @ $ ^ * _ = + . -</p>

          <label>
            Restore mode
            <select value={restoreMode} onChange={change(setRestoreMode)} disabled={active}>
              <option value="neutralized">Neutralized for testing</option>
              <option value="production">Production</option>
            </select>
          </label>

          <label style={{ display: 'flex', gap: 8 }}>
            <input
              type="checkbox"
              style={{ width: 'auto' }}
              checked={reviewed}
              disabled={active}
              onChange={(event) => setReviewed(event.target.checked)}
            />
            {restoreMode === 'production'
              ? 'The source instance is off. I approve restoring live scheduled actions, email, and integrations from this backup.'
              : 'Create an isolated test instance with scheduled jobs and standard integrations disabled.'}
          </label>

          <div className="orb-toolbar">
            <button
              type="submit"
              className="orb-icon"
              title="Start imported restore"
              aria-label="Start imported restore"
              disabled={!canCreate}
            >
              <Play size={14} />
            </button>

            <button
              type="button"
              className="orb-icon"
              title="Close restore form"
              aria-label="Close restore form"
              disabled={creating}
              onClick={() => {
                setOpen(false);
                setPassword('');
                setMaster('');
                setReviewed(false);
              }}
            >
              <X size={14} />
            </button>
          </div>
        </form>
      )}

      {loaded && !jobs.length && (
        <p className="odoo-muted">No instances restored from this import yet.</p>
      )}

      {jobs.map((job, index) => (
        <details key={job.targetId} open={index === 0} style={{ marginTop: 10 }}>
          <summary>
            {job.name || job.targetId} · {job.restoreMode === 'production' ? 'Production' : 'Neutralized'} · {job.state}
          </summary>

          <p>{job.phase}</p>
          {job.error && <p className="error">{job.error}</p>}

          {job.state === 'completed' && (
            <>
              <p className="srv-notice">
                Restore checks passed. Refresh the server’s instance list to open {job.name}.
              </p>
              <p>Attachment files verified: {job.verifiedFiles ?? '—'}</p>
              <p>
                Administrator login:{' '}
                {job.checks?.administratorLoginVerified ? 'verified' : 'not recorded'}
              </p>
              <p>
                Scheduled jobs {job.checks?.scheduledJobsDisabled === true
                  ? 'disabled'
                  : job.checks?.scheduledJobsDisabled === false ? 'enabled in the database' : 'status unavailable'}
              </p>
              <p>Database neutralized {job.checks?.neutralized ? 'yes' : job.checks?.neutralized === false ? 'no' : 'status unavailable'}</p>
              <p>Installed addons checked {job.checks?.installedModules ? Object.keys(job.checks.installedModules).length : '—'}</p>

              {job.checks?.recordCounts && (
                <details>
                  <summary>Restored records</summary>
                  <table className="orb-table">
                    <tbody>
                      {Object.entries(job.checks.recordCounts).map(([table, count]) => (
                        <tr key={table}>
                          <td>{table}</td>
                          <td>{count}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </details>
              )}
            </>
          )}

          <p>
            Target: <code style={{ overflowWrap: 'anywhere' }}>{job.targetId}</code>
          </p>
        </details>
      ))}
    </section>
  );
}
