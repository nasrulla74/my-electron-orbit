import React, {
  useCallback,
  useEffect,
  useState
} from "react";

import {
  Plus,
  Search,
  RefreshCw,
  Clock3,
  Cloud,
  X,
  CloudDownload,
  CloudUpload,
  RotateCcw,
  Check,
  ArrowLeft
} from "lucide-react";

import BackupSchedulePanel from "../backups/BackupSchedulePanel.jsx";
import R2Panel from "../backups/R2Panel.jsx";
import BackupDownloadButton from "../backups/BackupDownloadButton.jsx";

import "../../styles/recovery-workspace.css";

const api = () => window.orbit.servers;

async function request(promise) {
  const result = await promise;

  if (result.error) {
    throw new Error(result.error);
  }

  return result.data;
}

const date = value =>
  value
    ? new Date(
        typeof value === "number"
          ? value * 1000
          : value
      ).toLocaleString()
    : "—";

const size = value =>
  Number.isFinite(value)
    ? (value / 1024 ** 2).toFixed(1) + " MB"
    : "—";

const active = row =>
  ["queued", "running", "unknown"].includes(row?.state);

const recovered = row =>
  ["completed", "pruned"].includes(row.state) &&
  row.r2RecoveryState === "verified" &&
  row.r2RecoveryId &&
  row.r2RecoveredSha256 === row.sha256 &&
  row.r2RecoveredSnapshot === row.offsiteSnapshot &&
  row.r2RecoveredRepoId === row.offsiteRepoId;

const blankRestore = {
  backupId: "",
  archiveSource: "local",
  name: "",
  adminLogin: "restored_admin",
  adminPassword: "",
  masterPassword: ""
};

export function IconButton({
  label,
  children,
  ...props
}) {
  return (
    <button
      type="button"
      className="orb-icon"
      title={label}
      aria-label={label}
      {...props}
    >
      {children}
    </button>
  );
}

function Field({ label, value }) {
  return (
    <div className="orb-field">
      <span>{label}</span>

      <code>
        {["string", "number"].includes(typeof value)
          ? value
          : "—"}
      </code>
    </div>
  );
}

function Status({ value }) {
  return (
    <span className={`orb-status ${value || "unknown"}`}>
      {value || "—"}
    </span>
  );
}

export default function RecoveryWorkspace({
  instanceId,
  instanceName,
  version,
  view,
  archived = false,
  onViewChange
}) {
  const [backups, setBackups] = useState([]);
  const [restores, setRestores] = useState([]);
  const [r2, setR2] = useState(null);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState(false);

  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [filter, setFilter] = useState("");
  const [query, setQuery] = useState("");

  const [drawer, setDrawer] = useState(null);
  const [refreshKey, setRefreshKey] = useState(0);

  const [mode, setMode] = useState(
    version === "16.0" ? "online" : "maintenance"
  );

  const [form, setForm] = useState(blankRestore);
  const [review, setReview] = useState(false);

  const refresh = () =>
    setRefreshKey(key => key + 1);

  const onR2 = useCallback(
    value => setR2(value),
    []
  );

  useEffect(() => {
    let stopped = false;
    let timer;

    async function poll() {
      if (document.hidden) {
        timer = setTimeout(poll, 7000);
        return;
      }

      setLoading(true);

      const results = await Promise.allSettled([
        request(api().instanceBackups(instanceId)),
        request(api().instanceRestores(instanceId)),
        request(api().r2Status(instanceId))
      ]);

      if (stopped) return;

      if (results[0].status === "fulfilled") {
        setBackups(results[0].value);
      }

      if (results[1].status === "fulfilled") {
        setRestores(results[1].value);
      }

      if (results[2].status === "fulfilled") {
        setR2(results[2].value);
      }

      setLoadError(
        results
          .filter(row => row.status === "rejected")
          .map(row => row.reason.message)
          .join(" · ")
      );

      setLoading(false);
      timer = setTimeout(poll, 7000);
    }

    if (!busy) poll();

    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [instanceId, refreshKey, busy]);

  useEffect(() => {
    setFilter("");
    setQuery("");
    setDrawer(null);
    setError("");
  }, [view, instanceId]);

  useEffect(() => {
    function escape(event) {
      if (event.key === "Escape" && !busy) close();
    }

    window.addEventListener("keydown", escape);

    return () =>
      window.removeEventListener("keydown", escape);
  }, [busy]);

  function close() {
    setDrawer(null);
    setForm(blankRestore);
    setReview(false);
    setError("");
  }

  function open(kind, id = "") {
    setError("");
    setReview(false);
    setDrawer({ kind, id });
  }

  function change(key, value) {
    setForm(current => ({
      ...current,
      [key]: value
    }));
  }

  const candidates = backups.filter(row =>
    form.archiveSource === "r2"
      ? recovered(row)
      : row.state === "completed"
  );

  const backup = backups.find(
    row => row.id === drawer?.id
  );

  const job = restores.find(
    row => row.targetId === drawer?.id
  );

  const blocked = busy || Boolean(loadError);
  const restoreRunning = restores.some(active);
  const backupRunning = backups.some(active);

  function newRestore(row) {
    const available = backups.filter(item =>
      recovered(item) || item.state === "completed"
    );

    const chosen = row || available[0];

    setForm({
      ...blankRestore,
      archiveSource:
        chosen && recovered(chosen) ? "r2" : "local",
      backupId: chosen?.id || "",
      name: `${instanceName.slice(0, 20)}-restore-01`
    });

    open("newRestore");
  }

  async function perform(callback, message, done) {
    setBusy(true);
    setError("");
    setNotice("");

    try {
      await callback();
      setNotice(message);
      done?.();
      refresh();
    } catch (err) {
      setError(
        err.message +
        " Check current job status before retrying."
      );
    } finally {
      setBusy(false);
    }
  }

  function cloudAction(method) {
    perform(
      () => request(
        api()[method](instanceId, backup.id)
      ),
      "R2 job requested. It continues on the VPS " +
      "while Orbit is closed.",
      () => setR2(current => ({
        ...current,
        state: "queued"
      }))
    );
  }

  const rows = (
    view === "backups" ? backups : restores
  ).filter(row => {
    const text = [
      row.id || row.targetId,
      row.name || "",
      row.mode || "",
      row.phase || "",
      date(row.createdAt)
    ].join(" ").toLowerCase();

    return (
      (!filter || row.state === filter) &&
      text.includes(query.toLowerCase())
    );
  });

  const title = {
    backup: "Backup details",
    restore: "Restore details",
    newBackup: "Create backup",
    newRestore: review
      ? "Review restore"
      : "Restore as new instance",
    schedule: "Backup schedule",
    r2: "Cloudflare R2"
  }[drawer?.kind];

  return (
    <section className="orb-workspace">
      <div className="orb-main">
        <div className="orb-toolbar">
          <label className="orb-search">
            <Search size={14}/>

            <input
              aria-label={`Search ${view}`}
              placeholder={`Search ${view}…`}
              value={query}
              onChange={e => setQuery(e.target.value)}
            />
          </label>

          <select
            aria-label="Filter status"
            value={filter}
            onChange={e => setFilter(e.target.value)}
          >
            <option value="">All statuses</option>

            {[
              "completed",
              "running",
              "queued",
              "failed",
              ...(view === "backups"
                ? ["pruned"]
                : ["unknown"])
            ].map(value => (
              <option key={value}>{value}</option>
            ))}
          </select>

          <span className="orb-spacer"/>

          <IconButton
            label="Refresh history"
            disabled={busy || loading}
            onClick={refresh}
          >
            <RefreshCw size={15}/>
          </IconButton>

          {view === "backups" && (
            <>
              <IconButton
                label="Backup schedule"
                disabled={archived || version !== "16.0"}
                onClick={() => open("schedule")}
              >
                <Clock3 size={15}/>
              </IconButton>

              <IconButton
                label="Cloudflare R2 settings"
                onClick={() => open("r2")}
              >
                <Cloud size={15}/>
              </IconButton>
            </>
          )}

          <IconButton
            label={
              view === "backups"
                ? "Create backup"
                : "Restore as new instance"
            }
            disabled={
              blocked ||
              (
                view === "backups"
                  ? archived || backupRunning
                  : !['16.0', '17.0', '18.0', '19.0', '20.0'].includes(version) ||
                    restoreRunning ||
                    !backups.some(row =>
                      row.state === "completed" ||
                      recovered(row)
                    )
              )
            }
            onClick={() =>
              view === "backups"
                ? open("newBackup")
                : newRestore()
            }
          >
            <Plus size={17}/>
          </IconButton>
        </div>

        <div className="orb-caption">
          {view === "backups"
            ? "Recent backups"
            : "Recent restores"}

          <span>{rows.length}</span>
          <span className="orb-spacer"/>

          {loading
            ? "Refreshing…"
            : "Updates every 7s"}
        </div>

        {loadError && (
          <div className="error" role="alert">
            {loadError} Displayed status may be stale.
          </div>
        )}

        {notice && (
          <div className="orb-notice" role="status">
            {notice}
          </div>
        )}

        {error && !drawer && (
          <div className="error" role="alert">
            {error}
          </div>
        )}

        <div className="orb-table-wrap">
          <table className="orb-table">
            <thead>
              <tr>
                {(
                  view === "backups"
                    ? [
                        "Created", "Type", "Size",
                        "Status", "R2", "Restore check", ""
                      ]
                    : [
                        "Instance", "Created", "Source",
                        "Status", "Files", ""
                      ]
                ).map((label, index) => (
                  <th key={index}>{label}</th>
                ))}
              </tr>
            </thead>

            <tbody>
              {rows.map(row => (
                <tr
                  key={row.id || row.targetId}
                  className={
                    drawer?.id === (row.id || row.targetId)
                      ? "orb-selected"
                      : ""
                  }
                  onClick={() => open(
                    view === "backups" ? "backup" : "restore",
                    row.id || row.targetId
                  )}
                >
                  {view === "backups" ? (
                    <>
                      <td>
                        <button
                          className="orb-link"
                          onClick={e => {
                            e.stopPropagation();
                            open("backup", row.id);
                          }}
                        >
                          {date(row.createdAt)}
                        </button>
                      </td>

                      <td>
                        {row.scheduled ? "Scheduled" : "Manual"}
                        <small>{row.mode || "maintenance"}</small>
                      </td>

                      <td>{size(row.sizeBytes)}</td>
                      <td><Status value={row.state}/></td>

                      <td>
                        <Status value={row.offsiteState || "none"}/>
                      </td>

                      <td>
                        {row.verification ===
                        "restored_on_test_instance"
                          ? <span className="orb-good">Verified</span>
                          : "Pending"}
                      </td>
                    </>
                  ) : (
                    <>
                      <td>
                        <button
                          className="orb-link"
                          onClick={e => {
                            e.stopPropagation();
                            open("restore", row.targetId);
                          }}
                        >
                          {row.name}
                        </button>
                      </td>

                      <td>{date(row.createdAt)}</td>

                      <td>
                        {(
                          row.checks?.archiveSource ||
                          row.archiveSource
                        ) === "r2"
                          ? "R2 copy"
                          : "VPS archive"}
                      </td>

                      <td><Status value={row.state}/></td>
                      <td>{row.verifiedFiles ?? "—"}</td>
                    </>
                  )}

                  <td>›</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {!rows.length && (
          <div className="orb-empty">
            {loading
              ? "Loading history…"
              : query || filter
                ? "No matching records."
                : `No ${view} yet.`}
          </div>
        )}

        <p className="orb-footnote">
          {view === "backups"
            ? "Jobs run on the VPS. Select a backup for " +
              "verification, download and R2 recovery."
            : "Restores create separate isolated instances " +
              "with scheduled jobs disabled."}
        </p>
      </div>

      {drawer ? (
        <aside className="orb-drawer" aria-label={title}>
          <header>
            <h3>{title}</h3>

            <IconButton
              label="Close details"
              disabled={busy}
              onClick={close}
            >
              <X size={16}/>
            </IconButton>
          </header>

          <div className="orb-drawer-body">
            {error && (
              <div className="error" role="alert">{error}</div>
            )}

            {busy && (
              <p role="status">
                Requesting… keep Orbit open until
                this request returns.
              </p>
            )}

            {drawer.kind === "schedule" && (
              <BackupSchedulePanel instanceId={instanceId}/>
            )}

            {drawer.kind === "r2" && (
              archived ? (
                <>
                  <p>
                    Instance deleted. Existing R2 copies remain
                    available through backup recovery.
                  </p>

                  <Field
                    label="Repository"
                    value={r2?.repository}
                  />

                  <Field
                    label="Repository ID"
                    value={r2?.repoId}
                  />
                </>
              ) : (
                <R2Panel
                  instanceId={instanceId}
                  onStatusChange={onR2}
                />
              )
            )}

            {drawer.kind === "backup" && backup && (
              <>
                <div className="orb-detail-status">
                  <Status value={backup.state}/>
                  <span>{backup.phase}</span>
                </div>

                <div className="orb-actions">
                  {backup.state === "completed" && (
                    <BackupDownloadButton
                      instanceId={instanceId}
                      backup={backup}
                    />
                  )}

                  {backup.offsiteState === "verified" && (
                    <IconButton
                      label="Recover archive from R2"
                      disabled={
                        blocked || active(r2) || !r2?.configured
                      }
                      onClick={() => cloudAction("recoverR2")}
                    >
                      <CloudDownload size={16}/>
                    </IconButton>
                  )}

                  {backup.state === "completed" &&
                    backup.offsiteState !== "verified" && (
                    <IconButton
                      label="Upload backup to R2"
                      disabled={
                        blocked || active(r2) || !r2?.enabled
                      }
                      onClick={() => cloudAction("uploadR2")}
                    >
                      <CloudUpload size={16}/>
                    </IconButton>
                  )}

                  <IconButton
                    label="Restore this backup as new instance"
                    disabled={
                      blocked ||
                      !['16.0', '17.0', '18.0', '19.0', '20.0'].includes(version) ||
                      restoreRunning ||
                      !(
                        backup.state === "completed" ||
                        recovered(backup)
                      )
                    }
                    onClick={() => newRestore(backup)}
                  >
                    <RotateCcw size={16}/>
                  </IconButton>
                </div>

                <Field label="Created" value={date(backup.createdAt)}/>
                <Field label="Backup ID" value={backup.id}/>

                <Field
                  label="Mode"
                  value={
                    `${backup.mode || "maintenance"} · ` +
                    (backup.scheduled ? "scheduled" : "manual")
                  }
                />

                <Field
                  label="Archive size"
                  value={size(backup.sizeBytes)}
                />

                <Field
                  label="Attachment files verified"
                  value={backup.verifiedFiles}
                />

                <h4>Verification</h4>

                <p className={
                  backup.applicationStartUnchanged
                    ? "orb-good"
                    : "orb-muted"
                }>
                  {backup.mode !== "online"
                    ? "Maintenance backup"
                    : backup.applicationStartUnchanged === true
                      ? "Odoo did not restart."
                      : backup.applicationStartUnchanged === false
                        ? "Odoo restarted. Review server activity."
                        : "Restart check not recorded."}
                </p>

                <Field
                  label="Started before"
                  value={backup.applicationStartedBefore}
                />

                <Field
                  label="Started after"
                  value={backup.applicationStartedAfter}
                />

                <p>
                  {backup.verification === "restored_on_test_instance"
                    ? `Restore checked on ${backup.restoreTargetName}. ` +
                      `Files verified: ${backup.restoreVerifiedFiles}.`
                    : "Restore verification pending."}
                </p>

                <Field
                  label="Archive on VPS"
                  value={backup.archivePath}
                />

                <Field label="SHA-256" value={backup.sha256}/>

                <h4>Cloudflare R2</h4>

                <Field
                  label="Encrypted copy"
                  value={backup.offsiteState || "Not uploaded"}
                />

                <Field
                  label="Snapshot"
                  value={backup.offsiteSnapshot}
                />

                <Field
                  label="Recovered copy"
                  value={backup.r2RecoveryState || "Not recovered"}
                />

                <Field
                  label="Recovered path"
                  value={backup.r2RecoveredPath}
                />

                {[
                  backup.error,
                  backup.restartError,
                  backup.cleanupError,
                  backup.offsiteError,
                  backup.r2RecoveryError
                ].filter(Boolean).map((message, index) => (
                  <div className="error" key={index}>
                    {String(message)}
                  </div>
                ))}
              </>
            )}

            {drawer.kind === "restore" && job && (
              <>
                <h4>{job.name}</h4>
                <Status value={job.state}/>
                <p>{job.phase}</p>

                {job.error && (
                  <div className="error">{String(job.error)}</div>
                )}

                <Field label="Target ID" value={job.targetId}/>
                <Field label="Created" value={date(job.createdAt)}/>

                <Field
                  label="Archive source"
                  value={
                    (
                      job.checks?.archiveSource ||
                      job.archiveSource
                    ) === "r2"
                      ? "R2 recovered copy"
                      : "VPS archive"
                  }
                />

                <Field
                  label="R2 snapshot"
                  value={job.checks?.r2Snapshot}
                />

                <Field
                  label="Attachment files verified"
                  value={job.verifiedFiles}
                />

                {job.checks && (
                  <>
                    <h4>Restore checks</h4>

                    <Field
                      label="Administrator login"
                      value={
                        job.checks.administratorLoginVerified
                          ? "Verified"
                          : "Pending"
                      }
                    />

                    <Field
                      label="Scheduled jobs"
                      value={
                        job.checks.scheduledJobsDisabled
                          ? "Disabled"
                          : "Review required"
                      }
                    />

                    <Field
                      label="Standard integrations"
                      value={
                        job.checks.neutralized
                          ? "Neutralized"
                          : "Review required"
                      }
                    />

                    <Field
                      label="Installed addons"
                      value={
                        Object.keys(
                          job.checks.installedModules || {}
                        ).length
                      }
                    />

                    <p>
                      {job.checks.moduleSnapshotMatched
                        ? "Addon versions match the backup."
                        : "Review addon compatibility."}
                    </p>

                    <h4>Database records</h4>

                    {Object.entries(
                      job.checks.recordCounts || {}
                    ).map(([name, count]) => (
                      <Field
                        key={name}
                        label={name}
                        value={count}
                      />
                    ))}
                  </>
                )}

                {job.verificationNote && (
                  <p className="odoo-warning">
                    {job.verificationNote}
                  </p>
                )}

                <p className="odoo-warning">
                  Review business records, attachments and custom
                  workflows before enabling production activity.
                </p>
              </>
            )}

            {drawer.kind === "newBackup" && (
              <form onSubmit={event => {
                event.preventDefault();

                perform(
                  () => request(
                    api().createInstanceBackup(instanceId, mode)
                  ),
                  "Backup queued on the VPS.",
                  close
                );
              }}>
                <label>
                  Backup mode

                  <select
                    aria-label="Backup mode"
                    value={mode}
                    onChange={event =>
                      setMode(event.target.value)
                    }
                    disabled={busy}
                  >
                    <option
                      value="online"
                      disabled={version !== "16.0"}
                    >
                      Online snapshot — Odoo 16
                    </option>

                    <option value="maintenance">
                      Maintenance — stops Odoo
                    </option>
                  </select>
                </label>

                <p className="odoo-warning">
                  {mode === "online"
                    ? "Odoo keeps running. Avoid module upgrades " +
                      "during the backup. Server load can increase."
                    : "Odoo stops during the snapshot. Active users " +
                      "will be disconnected; Odoo resumes afterwards " +
                      "if it was running."}
                </p>

                <p>
                  Archives contain configuration credentials.
                  A checksum does not replace a restore test.
                </p>

                <button
                  className="orb-icon orb-primary"
                  aria-label="Confirm backup"
                  title="Confirm backup"
                  disabled={blocked || backupRunning}
                >
                  <Check size={17}/>
                </button>
              </form>
            )}

            {drawer.kind === "newRestore" && (
              <form onSubmit={event => {
                event.preventDefault();

                if (!review) {
                  setReview(true);
                  return;
                }

                perform(
                  () => request(
                    api().startBackupRestore({
                      id: instanceId,
                      ...form
                    })
                  ),
                  "Restore requested. Follow its progress in Restores.",
                  () => {
                    close();
                    onViewChange("restores");
                  }
                );
              }}>
                {!review ? (
                  <>
                    <label>
                      Archive source

                      <select
                        aria-label="Archive source"
                        value={form.archiveSource}
                        onChange={event => {
                          const source = event.target.value;

                          const available = backups.filter(row =>
                            source === "r2"
                              ? recovered(row)
                              : row.state === "completed"
                          );

                          setForm(current => ({
                            ...current,
                            archiveSource: source,
                            backupId: available[0]?.id || ""
                          }));
                        }}
                      >
                        <option value="local">VPS archive</option>
                        <option value="r2">R2 recovered copy</option>
                      </select>
                    </label>

                    <label>
                      Backup

                      <select
                        aria-label="Backup"
                        value={form.backupId}
                        onChange={event =>
                          change("backupId", event.target.value)
                        }
                        required
                      >
                        <option value="">Select backup</option>

                        {candidates.map(row => (
                          <option key={row.id} value={row.id}>
                            {date(row.createdAt)} · {row.id.slice(0, 8)}
                          </option>
                        ))}
                      </select>
                    </label>

                    {form.archiveSource === "r2" && (
                      <p className="orb-muted">
                        Recover a copy from the backup details first.
                        Only verified recovered copies appear here.
                      </p>
                    )}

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
                      Administrator login
                      <input
                        value={form.adminLogin}
                        onChange={event =>
                          change("adminLogin", event.target.value)
                        }
                        maxLength={150}
                        autoComplete="off"
                        required
                      />
                    </label>

                    <label>
                      Administrator password
                      <input
                        type="password"
                        value={form.adminPassword}
                        onChange={event =>
                          change("adminPassword", event.target.value)
                        }
                        minLength={12}
                        maxLength={200}
                        autoComplete="new-password"
                        required
                      />
                    </label>

                    <label>
                      New master password
                      <input
                        type="password"
                        value={form.masterPassword}
                        onChange={event =>
                          change("masterPassword", event.target.value)
                        }
                        pattern="[A-Za-z0-9!@$^*_=+.-]{12,200}"
                        title="12–200 characters: letters, numbers or ! @ $ ^ * _ = + . -"
                        autoComplete="new-password"
                        required
                      />
                    </label>
                  </>
                ) : (
                  <>
                    <Field label="New instance" value={form.name}/>

                    <Field
                      label="Source"
                      value={
                        form.archiveSource === "r2"
                          ? "Verified R2 recovered copy"
                          : "Local VPS archive"
                      }
                    />

                    <Field label="Backup ID" value={form.backupId}/>

                    <p className="odoo-warning">
                      Create a separate isolated instance using the Odoo version recorded in the backup.
                      Scheduled jobs and standard integrations
                      will be disabled. The original instance
                      stays intact.
                    </p>

                    <p>
                      Custom integration code requires review
                      before production use.
                    </p>
                  </>
                )}

                <div className="orb-actions">
                  {review && (
                    <IconButton
                      label="Back to restore form"
                      disabled={busy}
                      onClick={() => setReview(false)}
                    >
                      <ArrowLeft size={16}/>
                    </IconButton>
                  )}

                  <button
                    className="orb-icon orb-primary"
                    aria-label={review ? "Confirm restore" : "Review restore"}
                    title={review ? "Confirm restore" : "Review restore"}
                    disabled={
                      blocked ||
                      restoreRunning ||
                      !candidates.some(row => row.id === form.backupId)
                    }
                  >
                    <Check size={17}/>
                  </button>
                </div>
              </form>
            )}
          </div>
        </aside>
      ) : (
        <aside className="orb-detail-placeholder">
          <span>
            Select a {view === "backups" ? "backup" : "restore"}
            <small>Details appear here</small>
          </span>
        </aside>
      )}
    </section>
  );
}