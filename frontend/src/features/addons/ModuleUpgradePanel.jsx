import React, { useEffect, useState } from 'react';

import { RefreshCw, Wrench, Search, X } from 'lucide-react';

async function request(promise) {
  const result = await promise;
  if (result.error) throw new Error(result.error);
  return result.data;
}

export default function ModuleUpgradePanel({ instanceId, version }) {
  const [data, setData] = useState({
    modules: [],
    jobs: [],
    log: '',
    blocked: null,
  });
  const [selected, setSelected] = useState([]);
  const [search, setSearch] = useState('');
  const [detailsOpen, setDetailsOpen] = useState(true);
  const [jobId, setJobId] = useState('');
  const [reviewed, setReviewed] = useState(false);
  const [failureTest, setFailureTest] = useState(false);
  const [moduleAction, setModuleAction] = useState('upgrade');
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [key, setKey] = useState(0);

  useEffect(() => {
    let stopped = false;
    let timer;

    async function poll() {
      if (document.hidden) {
        timer = setTimeout(poll, 5000);
        return;
      }

      try {
        const result = await request(window.orbit.servers.moduleUpgradeInfo(instanceId, jobId));

        if (!stopped) {
          setData((current) => ({
            ...result,
            modules: result.modules ?? current.modules,
          }));
          setLoaded(true);
          setLoadError('');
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
  }, [instanceId, jobId, key, busy]);

  const eligible = data.modules.filter((row) =>
    moduleAction === 'upgrade'
      ? row.state === 'installed'
      : ['uninstalled', 'not_discovered'].includes(row.state),
  );

  const filteredModules = eligible.filter((row) =>
    [row.name, row.repository, row.state, row.version]
      .filter(Boolean)
      .join(' ')
      .toLowerCase()
      .includes(search.trim().toLowerCase()),
  );

  const selectionVersion = JSON.stringify(
    data.modules.filter((row) => selected.includes(row.name)),
  );

  useEffect(() => {
    setReviewed(false);
  }, [selectionVersion]);

  const active =
    busy || data.busy || data.jobs.some((row) => ['queued', 'running'].includes(row.state));

  const recoveryRequired = data.jobs.some((row) => row.databaseRestoreRequired);

  const problem = error || loadError || data.catalogError;

  const canUpgrade =
    loaded &&
    !active &&
    !data.blocked &&
    !problem &&
    ['16.0', '17.0', '18.0', '19.0', '20.0'].includes(version) &&
    selected.length > 0 &&
    selected.length <= 20 &&
    selected.every((name) => eligible.some((row) => row.name === name)) &&
    reviewed;

  async function upgrade() {
    setBusy(true);
    setError('');

    try {
      const result = await request(
        window.orbit.servers.upgradeInstanceModules({
          id: instanceId,
          modules: selected,
          moduleAction,
          reviewed: true,
          failureTest,
        }),
      );

      setJobId(result.id);
      setDetailsOpen(true);
      setSelected([]);
      setKey((value) => value + 1);
    } catch (err) {
      setError(err.message + ' Refresh job status before retrying.');
    } finally {
      setReviewed(false);
      setBusy(false);
      setFailureTest(false);
    }
  }

  return (
    <section
      className={`orb-workspace orbit-addon-workspace ${
        detailsOpen && (data.selectedId || data.log) ? 'has-selection' : ''
      }`}
    >
      <div className="orb-main">
        <div className="orb-toolbar">
          <div className="orbit-backups-search">
            <Search size={14} />

            <input
              type="search"
              placeholder="Search modules..."
              aria-label="Search modules"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>

          <span className="orbit-directory-count">
            {selected.length} selected / {eligible.length}
          </span>

          <span className="orb-spacer" />

          <button
            className="orb-icon"
            title="Refresh module upgrades"
            aria-label="Refresh module upgrades"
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
            title={`Back up and ${moduleAction} selected modules`}
            aria-label={`Back up and ${moduleAction} selected modules`}
            disabled={!canUpgrade}
            onClick={upgrade}
          >
            <Wrench size={15} />
          </button>
        </div>

        {problem && <div className="error">{problem}</div>}

        {data.blocked && (
          <div className="odoo-warning">
            {recoveryRequired ? (
              <>
                This instance is held for database recovery. Restore its pre-upgrade backup as a new
                instance: <code>{data.blocked.backupId}</code>. Odoo restart is blocked; configured
                backup schedules are paused.
              </>
            ) : (
              <>
                Module-upgrade maintenance is active. Odoo will resume after the upgrade and login
                checks pass.
              </>
            )}
          </div>
        )}

        {!data.blocked && (
          <>
            <div
              style={{
                padding: '8px 0',
                fontSize: 11,
              }}
            >
              <select
                aria-label="Module action"
                value={moduleAction}
                disabled={active}
                style={{ width: 'auto', fontSize: 11 }}
                onChange={(event) => {
                  setModuleAction(event.target.value);
                  setSelected([]);
                  setReviewed(false);
                  setFailureTest(false);
                  setError('');
                }}
              >
                <option value="upgrade">Upgrade installed addons</option>
                <option value="install">Install addons</option>
              </select>

              {moduleAction === 'install' && (
                <p className="odoo-muted">
                  Odoo also installs required available dependencies. This can enable additional
                  apps.
                </p>
              )}
            </div>
            <div style={{ maxHeight: 240, overflow: 'auto' }}>
              <table className="orb-table" style={{ fontSize: 11 }}>
                <thead>
                  <tr>
                    <th></th>
                    <th>custom addon</th>
                    <th>State / version</th>
                  </tr>
                </thead>

                <tbody>
                  {filteredModules.map((row) => (
                    <tr key={row.name}>
                      <td>
                        <input
                          type="checkbox"
                          aria-label={`Select ${row.name}`}
                          style={{ width: 'auto' }}
                          disabled={
                            active ||
                            Boolean(problem) ||
                            (selected.length >= 20 && !selected.includes(row.name))
                          }
                          checked={selected.includes(row.name)}
                          onChange={(event) => {
                            const checked = event.target.checked;

                            setSelected((current) =>
                              checked
                                ? [...current, row.name]
                                : current.filter((name) => name !== row.name),
                            );

                            setReviewed(false);
                          }}
                        />
                      </td>

                      <td>
                        {row.name}
                        <small>{row.repository}</small>
                      </td>

                      <td>
                        {row.state === 'not_discovered' ? 'Available from repository' : row.state}
                        <small>{row.version || '—'}</small>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {loaded && !eligible.length && !active && !problem && (
              <p>No matching custom addons found in registered repositories.</p>
            )}

            <label
              style={{
                display: 'flex',
                gap: 8,
                fontSize: 11,
                marginTop: 10,
              }}
            >
              <input
                type="checkbox"
                style={{ width: 'auto' }}
                checked={failureTest}
                disabled={active}
                onChange={(event) => {
                  setFailureTest(event.target.checked);
                  setReviewed(false);
                }}
              />
              Disposable instance only: simulate failure after the upgrade. Odoo will remain stopped
              and backup schedules will pause. Recovery requires restoring the pre-upgrade backup as
              a new instance.
            </label>

            <label
              style={{
                display: 'flex',
                gap: 8,
                fontSize: 11,
                marginTop: 10,
              }}
            >
              <input
                type="checkbox"
                style={{ width: 'auto' }}
                checked={reviewed}
                disabled={active || !selected.length}
                onChange={(event) => setReviewed(event.target.checked)}
              />
              I approve a fresh backup, Odoo downtime (including the maintenance backup on Odoo
              17–20) and database changes for the selected modules. Failure requires backup-based
              recovery; code rollback cannot undo database changes.
            </label>
          </>
        )}

        {data.busy && (
          <p className="odoo-muted">An instance operation is running. Selection is paused.</p>
        )}

        <div className="orb-table-wrap">
          <table className="orbit-runtime-table">
            <thead>
              <tr>
                <th aria-label="Selection"></th>
                <th>Module</th>
                <th>Status / Version</th>
              </tr>
            </thead>

            <tbody>
              {data.jobs.map((job) => (
                <tr
                  key={job.id}
                  onClick={() => {
                    setJobId(job.id);
                    setDetailsOpen(true);
                  }}
                >
                  <td>
                    <button
                      className="orb-link"
                      onClick={() => {
                        setJobId(job.id);
                        setDetailsOpen(true);
                      }}
                    >
                      {new Date(job.createdAt * 1000).toLocaleString()}
                    </button>
                  </td>
                  <td>
                    {job.moduleAction || 'upgrade'} · {job.state}
                  </td>
                  <td style={{ whiteSpace: 'normal' }}>{job.phase}</td>
                </tr>
              ))}
              {loaded && !filteredModules.length && (
                <tr>
                  <td colSpan={3} className="orbit-runtime-empty">
                    No matching modules.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <aside className="orb-drawer" hidden={!detailsOpen || (!data.selectedId && !data.log)}>
        <header>
          <div>
            <h3>Operation details</h3>
            <small>Module installation and upgrade</small>
          </div>

          <button
            className="orbit-runtime-icon"
            title="Close details"
            aria-label="Close details"
            onClick={() => setDetailsOpen(false)}
          >
            <X size={14} />
          </button>
        </header>

        <div className="orb-drawer-body">
          {data.jobs
            .filter((job) => job.id === data.selectedId)
            .map((job) => (
              <div key={job.id} style={{ fontSize: 11 }}>
                <p>Selected modules: {(job.modules || []).join(', ')}</p>
                {job.failureTestTriggered && (
                  <p className="odoo-warning">
                    Recovery test triggered. The failed status is expected. Restore the referenced
                    pre-upgrade backup as a new instance.
                  </p>
                )}
                {job.error && <p className="error">{job.error}</p>}

                {job.moduleUpgradeVerified && (
                  <p className="srv-notice">
                    Database module upgrade and login checks passed. Verify business workflows.
                  </p>
                )}

                {job.backupId && (
                  <p>
                    Pre-upgrade backup: <code>{job.backupId}</code> — available in Backups.
                  </p>
                )}

                {job.upgradedVersions && (
                  <p>
                    Installed versions:{' '}
                    {Object.entries(job.upgradedVersions)
                      .map(([name, value]) => `${name}: ${value}`)
                      .join(' · ')}
                  </p>
                )}
              </div>
            ))}

          {data.log && (
            <pre className="odoo-logs" style={{ maxHeight: 240, fontSize: 10 }}>
              {data.log}
            </pre>
          )}
        </div>
      </aside>
    </section>
  );
}
