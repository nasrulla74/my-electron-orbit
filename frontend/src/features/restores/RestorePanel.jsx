import React, { useEffect, useState } from "react";
import { RotateCcw } from "lucide-react";
import "../../styles/restore-panel.css";

async function request(promise) {
  const result = await promise;

  if (result.error) {
    throw new Error(result.error);
  }

  return result.data;
}

function emptyForm() {
  return {
    backupId: "",
    name: "",
    archiveSource: "local",
    adminLogin: "restored_admin",
    adminPassword: "",
    masterPassword: ""
  };
}

export default function RestorePanel({
  instanceId,
  instanceName,
  backups
}) {
  const [jobs, setJobs] = useState([]);
  const [open, setOpen] = useState(false);
  const [review, setReview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);
  const [form, setForm] = useState(emptyForm);

  useEffect(() => {
    let canceled = false;
    let timer;

    async function refresh() {
      if (document.hidden) {
        timer = setTimeout(refresh, 10000);
        return;
      }

      try {
        const result = await request(
          window.orbit.servers.instanceRestores(
            instanceId
          )
        );

        if (!canceled) {
          setJobs(result);
          setLoadError("");
        }
      } catch (error) {
        if (!canceled) {
          setLoadError(error.message);
        }
      } finally {
        if (!canceled) {
          timer = setTimeout(refresh, 10000);
        }
      }
    }

    if (!busy) {
      refresh();
    }

    return () => {
      canceled = true;
      clearTimeout(timer);
    };
  }, [instanceId, busy, refreshKey]);

  const local = (backups || []).filter(
    backup => backup.state === "completed"
  );

  const recovered = (backups || []).filter(
    backup =>
      ["completed", "pruned"].includes(backup.state) &&
      backup.r2RecoveryState === "verified" &&
      backup.r2RecoveryId &&
      backup.r2RecoveredSha256 === backup.sha256 &&
      backup.r2RecoveredSnapshot === backup.offsiteSnapshot &&
      backup.r2RecoveredRepoId === backup.offsiteRepoId
  );

  const available =
    form.archiveSource === "r2"
      ? recovered
      : local;

  const selected = available.find(
    backup => backup.id === form.backupId
  );

  const running = jobs.some(job =>
    ["queued", "running", "unknown"].includes(
      job.state
    )
  );

  function change(key, value) {
    setForm(current => ({
      ...current,
      [key]: value
    }));
  }

  function close() {
    setOpen(false);
    setReview(false);
    setForm(emptyForm());
  }

  function showForm() {
    const source = recovered.length ? "r2" : "local";
    const rows = source === "r2" ? recovered : local;

    setForm({
      ...emptyForm(),
      archiveSource: source,
      backupId: rows[0].id,
      name:
        `${instanceName.slice(0, 22)}-` +
        `${source === "r2" ? "r2-" : ""}restore-01`
    });

    setError("");
    setReview(false);
    setOpen(true);
  }

  function sourceChanged(value) {
    const rows = value === "r2" ? recovered : local;

    setForm(current => ({
      ...current,
      archiveSource: value,
      backupId: rows[0]?.id || ""
    }));

    setError("");
  }

  async function start() {
    setBusy(true);
    setError("");

    try {
      await request(
        window.orbit.servers.startBackupRestore({
          id: instanceId,
          ...form
        })
      );

      close();
      setRefreshKey(value => value + 1);
    } catch (error) {
      setError(
        error.message +
        " Check restore history before retrying."
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="restore-panel">
      <div className="odoo-heading">
        <div>
          <h3>Restore test</h3>

          <p>
            Restore an Orbit Odoo 16.0–20.0 archive into a
            separate isolated instance.
          </p>
        </div>

        <button
          className="secondary"
          disabled={
            busy ||
            running ||
            (!local.length && !recovered.length) ||
            Boolean(loadError)
          }
          onClick={showForm}
        >
          <RotateCcw size={16} />
          Restore as new instance
        </button>
      </div>

      <p className="odoo-muted">
        For an R2 restore, first use Recover archive
        from R2 on its backup card. This creates a
        separate verified copy; the local archive
        is not used as a fallback.
      </p>

      {loadError && (
        <div className="error">
          {loadError} Restore progress may be stale.
        </div>
      )}

      {jobs.map(job => (
        <article
          className="backup-card"
          key={job.targetId}
        >
          <div className="odoo-result-heading">
            <strong>{job.name}</strong>

            <span
              className={`backup-state ${job.state}`}
            >
              {job.state}
            </span>
          </div>

          <p className="odoo-muted">{job.phase}</p>

          {job.error && (
            <div className="error">{job.error}</div>
          )}

          {job.verificationNote && (
            <p className="odoo-warning">
              {job.verificationNote}
            </p>
          )}

          {job.state === "completed" && (
            <>
              <div className="srv-notice">
                Technical restore checks passed.
                Attachment files verified:
                {" "}{job.verifiedFiles}.
                Return to the server’s instance list
                to open {job.name}.
              </div>

              {job.checks && (
                <div className="restore-checks">
                  <p>
                    Archive source:
                    {" "}
                    {job.checks.archiveSource === "r2"
                      ? "R2 recovered copy"
                      : "Local VPS archive"}
                  </p>

                  {job.checks.r2Snapshot && (
                    <p>
                      Restored R2 snapshot:
                      {" "}
                      {job.checks.r2Snapshot}
                    </p>
                  )}

                  <p>
                    Administrator login:
                    {" "}
                    {job.checks.administratorLoginVerified
                      ? "verified"
                      : "pending"}
                  </p>

                  <p>
                    Scheduled jobs:
                    {" "}
                    {job.checks.scheduledJobsDisabled
                      ? "disabled"
                      : "review required"}
                    {" · "}
                    Standard integrations:
                    {" "}
                    {job.checks.neutralized
                      ? "neutralized"
                      : "review required"}
                  </p>

                  <p>
                    Installed addons:
                    {" "}
                    {Object.keys(
                      job.checks.installedModules || {}
                    ).length}
                    {" · "}
                    {job.checks.moduleSnapshotMatched
                      ? "versions match backup"
                      : "snapshot list unavailable; registry and addon sources checked"}
                  </p>

                  <details>
                    <summary>
                      Restored database records
                    </summary>

                    <table>
                      <thead>
                        <tr>
                          <th>Table</th>
                          <th>Records</th>
                        </tr>
                      </thead>

                      <tbody>
                        {Object.entries(
                          job.checks.recordCounts || {}
                        ).map(([table, count]) => (
                          <tr key={table}>
                            <td>{table}</td>
                            <td>{count}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </details>

                  <p className="odoo-warning">
                    Review business records, attachments,
                    and custom addon workflows before
                    enabling production schedules.
                  </p>
                </div>
              )}
            </>
          )}
        </article>
      ))}

      {open && (
        <div className="srv-backdrop">
          <section
            className="srv-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="restore-title"
          >
            <h2 id="restore-title">
              {review
                ? "Review restore"
                : "Restore as new instance"}
            </h2>

            {error && (
              <div className="error" role="alert">
                {error}
              </div>
            )}

            {!review ? (
              <form
                onSubmit={event => {
                  event.preventDefault();
                  setReview(true);
                }}
              >
                <label>
                  Archive source

                  <select
                    aria-label="Archive source"
                    value={form.archiveSource}
                    onChange={event =>
                      sourceChanged(event.target.value)
                    }
                    required
                  >
                    <option
                      value="local"
                      disabled={!local.length}
                    >
                      Local VPS archive
                    </option>

                    <option
                      value="r2"
                      disabled={!recovered.length}
                    >
                      R2 recovered copy — SHA-256 verified
                    </option>
                  </select>
                </label>

                <label>
                  Backup

                  <select
                    aria-label="Backup"
                    value={form.backupId}
                    onChange={event =>
                      change(
                        "backupId",
                        event.target.value
                      )
                    }
                    required
                  >
                    {available.map(backup => (
                      <option
                        key={backup.id}
                        value={backup.id}
                      >
                        {new Date(
                          backup.createdAt * 1000
                        ).toLocaleString()}
                        {" · "}
                        {backup.id.slice(0, 8)}
                      </option>
                    ))}
                  </select>
                </label>

                <label>
                  New instance name

                  <input
                    value={form.name}
                    onChange={event =>
                      change("name", event.target.value)
                    }
                    pattern="[a-z][a-z0-9-]{2,39}"
                    maxLength={40}
                    required
                  />
                </label>

                <label>
                  Test administrator login

                  <input
                    value={form.adminLogin}
                    onChange={event =>
                      change(
                        "adminLogin",
                        event.target.value
                      )
                    }
                    maxLength={150}
                    required
                  />
                </label>

                <label>
                  New test administrator password

                  <input
                    type="password"
                    value={form.adminPassword}
                    onChange={event =>
                      change(
                        "adminPassword",
                        event.target.value
                      )
                    }
                    minLength={12}
                    maxLength={200}
                    autoComplete="new-password"
                    required
                  />
                </label>

                <label>
                  New database-manager master password

                  <input
                    type="password"
                    value={form.masterPassword}
                    onChange={event =>
                      change(
                        "masterPassword",
                        event.target.value
                      )
                    }
                    pattern="[A-Za-z0-9!@$^*_=+.-]{12,200}"
                    minLength={12}
                    maxLength={200}
                    autoComplete="new-password"
                    required
                  />
                </label>

                <p className="odoo-muted">
                  Master password: letters, numbers,
                  or ! @ $ ^ * _ = + . -
                </p>

                <div className="srv-form-actions">
                  <button
                    type="button"
                    className="secondary"
                    onClick={close}
                  >
                    Cancel
                  </button>

                  <button
                    className="primary"
                    disabled={!selected}
                  >
                    Review
                  </button>
                </div>
              </form>
            ) : (
              <>
                <p className="odoo-muted">
                  Source instance: {instanceName}
                  <br />
                  New target: {form.name}
                  <br />
                  Archive source:
                  {" "}
                  {form.archiveSource === "r2"
                    ? "R2 recovered copy"
                    : "Local VPS archive"}
                </p>

                {form.archiveSource === "r2" && (
                  <p className="odoo-muted">
                    R2 snapshot:
                    {" "}
                    {selected?.r2RecoveredSnapshot}
                  </p>
                )}

                <p className="odoo-warning">
                  Creates separate containers and storage.
                  The source remains running. Standard
                  integrations are neutralized, cron is
                  disabled, and browser access uses the
                  private SSH tunnel. The selected archive’s
                  checksum is checked again before import.
                </p>

                <div className="srv-form-actions">
                  <button
                    className="secondary"
                    disabled={busy}
                    onClick={() => {
                      setReview(false);
                      setError("");
                    }}
                  >
                    Back
                  </button>

                  <button
                    className="primary"
                    disabled={
                      busy ||
                      Boolean(error) ||
                      !selected
                    }
                    onClick={start}
                  >
                    {busy
                      ? "Starting…"
                      : "Confirm restore"}
                  </button>
                </div>
              </>
            )}
          </section>
        </div>
      )}
    </section>
  );
}