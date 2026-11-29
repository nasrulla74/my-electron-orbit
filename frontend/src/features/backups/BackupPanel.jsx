import React, { useEffect, useState } from "react";
import { Archive, RefreshCw } from "lucide-react";
import BackupDownloadButton from "./BackupDownloadButton.jsx";
import RestorePanel from "../restores/RestorePanel.jsx";
import BackupSchedulePanel from "./BackupSchedulePanel.jsx";
import R2Panel from "./R2Panel.jsx";
import R2BackupButton from "./R2BackupButton.jsx";

async function request(promise) {
  const result = await promise;
  if (result.error) throw new Error(result.error);
  return result.data;
}

function size(bytes) {
  if (!bytes) return "—";

  return bytes < 1024 ** 3
    ? `${(bytes / 1024 ** 2).toFixed(1)} MB`
    : `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}

export default function BackupPanel({
  instanceId,
  version,
  instanceName
}) {
  const [backups, setBackups] = useState([]);
  const [r2Info, setR2Info] = useState(null);

  const [mode, setMode] = useState(
    version === "16.0"
      ? "online"
      : "maintenance"
  );

  const [creating, setCreating] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [confirmation, setConfirmation] = useState(false);

  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    let canceled = false;
    let timer;

    async function refresh() {
      if (document.hidden) {
        timer = setTimeout(refresh, 5000);
        return;
      }

      setRefreshing(true);

      try {
        const rows = await request(
          window.orbit.servers.instanceBackups(instanceId)
        );

        if (!canceled) {
          setBackups(rows);
          setLoadError("");
        }
      } catch (error) {
        if (!canceled) {
          setLoadError(error.message);
        }
      } finally {
        if (!canceled) {
          setRefreshing(false);
          timer = setTimeout(refresh, 5000);
        }
      }
    }

    if (!creating) refresh();

    return () => {
      canceled = true;
      clearTimeout(timer);
    };
  }, [instanceId, creating, refreshKey]);

  async function createBackup() {
    setCreating(true);
    setError("");

    try {
      const result = await request(
        window.orbit.servers.createInstanceBackup(
          instanceId,
          mode
        )
      );

      setBackups(current => [
        {
          id: result.id,
          mode,
          createdAt: Date.now() / 1000,
          state: "queued",
          phase: "Queued"
        },
        ...current
      ]);

      setConfirmation(false);
      setRefreshKey(value => value + 1);

    } catch (error) {
      setError(
        error.message +
        " Check the backup list before retrying; " +
        "a remote job may have started."
      );
    } finally {
      setCreating(false);
    }
  }

  const running = backups.some(row =>
    ["queued", "running"].includes(row.state)
  );

  return (
    <section className="srv-panel">
      <div className="odoo-heading">
        <div>
          <h3>Backups — {instanceName}</h3>
          <p>
            Database, matching filestore,
            addons, and configuration.
          </p>
        </div>

        <button
          className="srv-icon-button"
          title="Refresh"
          aria-label="Refresh backups"
          disabled={creating || refreshing}
          onClick={() =>
            setRefreshKey(value => value + 1)
          }
        >
          <RefreshCw size={18} />
        </button>
      </div>

      <div
        className="srv-form-actions"
        style={{ marginBottom: 20 }}
      >
        <select
          className="backup-mode"
          aria-label="Backup mode"
          value={mode}
          disabled={creating || running}
          onChange={event =>
            setMode(event.target.value)
          }
        >
          <option
            value="online"
            disabled={version !== "16.0"}
          >
            Online snapshot — Odoo 16 testing
          </option>

          <option value="maintenance">
            Maintenance — stops Odoo during snapshot
          </option>
        </select>

        <button
          className="primary"
          disabled={
            creating ||
            running ||
            refreshing ||
            Boolean(loadError)
          }
          onClick={() => {
            setError("");
            setConfirmation(true);
          }}
        >
          <Archive size={16} />
          Create backup
        </button>
      </div>

      {loadError && (
        <div className="error" role="alert">
          {loadError} Progress may be stale.
        </div>
      )}

      {!confirmation && error && (
        <div className="error" role="alert">
          {error}
        </div>
      )}

      <p className="odoo-muted">
        Jobs run independently on the VPS.
        Archives contain configuration credentials.
        Checksums do not replace a successful restore test.
      </p>

        {version === "16.0" && (
  <RestorePanel
    instanceId={instanceId}
    instanceName={instanceName}
    backups={backups}
  />
)}

{version === "16.0" && (
  <BackupSchedulePanel
    instanceId={instanceId}
  />
)}

<R2Panel
  instanceId={instanceId}
  onStatusChange={setR2Info}
/>

      {backups.map(backup => (
        <article
          className="backup-card"
          key={backup.id}
        >
          <div className="odoo-result-heading">
            <strong>
              {new Date(
                backup.createdAt * 1000
              ).toLocaleString()}
            </strong>

            <span
              className={`backup-state ${backup.state}`}
            >
              {backup.state}
            </span>
          </div>

          <p className="odoo-muted">
            Mode: {backup.mode || "maintenance"}
            {" · "}
            {backup.phase}
            {backup.scheduled && " · Scheduled"}
          </p>

          {backup.error && (
            <div className="error">
              {backup.error}
            </div>
          )}

                  {backup.retentionError && (
              <div className="error">
                {backup.retentionError}
              </div>
            )}

          {backup.restartError && (
            <div className="error">
              {backup.restartError}
            </div>
          )}

          {backup.cleanupError && (
            <div className="error">
              {backup.cleanupError}
            </div>
          )}

         {backup.restoreNeeded && (
  <p className="odoo-warning">
    Odoo has not yet been confirmed restarted
    after the maintenance snapshot.
  </p>
)}

          {backup.verifiedFiles !== undefined && (
            <p className="odoo-muted">
              Snapshot attachment files verified:
              {" "}
              {backup.verifiedFiles}
            </p>
          )}

          {backup.state === "completed" && (
            <>
              <p className="odoo-muted">
                Archive size: {size(backup.sizeBytes)}
              </p>

              <label>
                Archive on VPS
                <input
                  readOnly
                  value={backup.archivePath}
                  onFocus={event =>
                    event.currentTarget.select()
                  }
                />
              </label>

              <label>
                SHA-256
                <input
                  readOnly
                  value={backup.sha256}
                  onFocus={event =>
                    event.currentTarget.select()
                  }
                />
              </label>

              <BackupDownloadButton
                  instanceId={instanceId}
                  backup={backup}
                />



                {backup.mode === "online" && (
  <div
    className={
      backup.applicationStartUnchanged === true
        ? "srv-notice"
        : "odoo-warning"
    }
  >
    <strong>
      {backup.applicationStartUnchanged === true
        ? "Odoo did not restart during this backup."
        : backup.applicationStartUnchanged === false
          ? "Odoo restarted during this backup. Review server activity."
          : "Restart verification was not recorded for this older backup."}
    </strong>

    {backup.applicationStartedBefore && (
      <p>
        Started before:
        {" "}
        {backup.applicationStartedBefore}
      </p>
    )}

    {backup.applicationStartedAfter && (
      <p>
        Started after:
        {" "}
        {backup.applicationStartedAfter}
      </p>
    )}
  </div>
)}




              <p
  className={
    backup.verification === "restored_on_test_instance"
      ? "srv-notice"
      : "odoo-warning"
  }
>
  {backup.verification === "restored_on_test_instance"
    ? `Technical restore checked on ${backup.restoreTargetName}. Attachment files verified: ${backup.restoreVerifiedFiles}. Review business data before production schedules.`
    : "Restore verification: pending."}
</p>
            </>
          )}
      {["completed", "pruned"].includes(backup.state) && (
  <R2BackupButton
    instanceId={instanceId}
    backup={backup}
    info={r2Info}
    onQueued={setR2Info}
  />
)}
        </article>
      ))}

      {!backups.length && !refreshing && !loadError && (
        <p className="odoo-muted">
          No backups yet.
        </p>
      )}

      {confirmation && (
        <div className="srv-backdrop">
          <section
            className="srv-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="backup-title"
          >
            <h2 id="backup-title">
              Create {mode} backup?
            </h2>

            <p className="odoo-muted">
              Instance: {instanceName}
            </p>

            {mode === "online" ? (
              <p className="odoo-warning">
                Odoo remains running.
                A helper exports a PostgreSQL snapshot
                and verifies its referenced attachment files.
                This can add server load and delay
                garbage collection or maintenance operations.
                Avoid module upgrades during the backup.
                Test mode: not yet proven by a full restore.
              </p>
            ) : (
              <p className="odoo-warning">
                Odoo stops while the database and
                files are captured, then resumes if
                it was running before.
                Active users will be disconnected.
              </p>
            )}

            {error && (
              <div className="error" role="alert">
                {error}
              </div>
            )}

            <div className="srv-form-actions">
              <button
                className="secondary"
                disabled={creating}
                onClick={() =>
                  setConfirmation(false)
                }
              >
                Cancel
              </button>

              <button
                className="primary"
                disabled={creating || Boolean(error)}
                onClick={createBackup}
              >
                {creating ? "Starting…" : "Confirm"}
              </button>
            </div>
          </section>
        </div>
      )}
    </section>
  );
}