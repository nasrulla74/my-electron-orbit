import React, { useState } from "react";

export default function R2BackupButton({
  instanceId,
  backup,
  info,
  onQueued
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const running = [
    "queued",
    "running"
  ].includes(info?.state);

  async function action(method) {
    setBusy(true);
    setError("");

    try {
      const response =
        await window.orbit.servers[method](
          instanceId,
          backup.id
        );

      if (response.error) {
        throw new Error(response.error);
      }

      onQueued(current => ({
        ...current,
        state: "queued"
      }));
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ marginTop: 12 }}>
      <p
        className={
          backup.offsiteState === "verified"
            ? "srv-notice"
            : "odoo-muted"
        }
      >
        R2 encrypted copy:
        {" "}
        {backup.offsiteState || "not uploaded"}

        {backup.offsiteState === "verified" &&
          " · Downloaded from R2 and SHA-256 verified"}
      </p>

      {backup.offsiteError && (
        <div className="error">
          {backup.offsiteError}
        </div>
      )}

      {error && (
        <div className="error">{error}</div>
      )}

      {backup.offsiteSnapshot && (
        <label>
          R2 snapshot ID

          <input
            readOnly
            value={backup.offsiteSnapshot}
            onFocus={event =>
              event.currentTarget.select()
            }
          />
        </label>
      )}

      {backup.state === "completed" &&
        backup.offsiteState !== "verified" && (
          <button
            type="button"
            className="secondary"
            disabled={
              busy ||
              running ||
              !info?.enabled
            }
            onClick={() => action("uploadR2")}
          >
            {busy
              ? "Requesting…"
              : backup.offsiteState === "failed"
                ? "Retry R2 upload"
                : "Upload this backup to R2"}
          </button>
        )}

      {backup.offsiteState === "verified" && (
        <>
          <button
            type="button"
            className="secondary"
            disabled={
              busy ||
              running ||
              !info?.configured
            }
            onClick={() => action("recoverR2")}
          >
            {busy
              ? "Requesting…"
              : "Recover archive from R2"}
          </button>

          {backup.r2RecoveryState && (
            <p
              className={
                backup.r2RecoveryState === "verified"
                  ? "srv-notice"
                  : "odoo-muted"
              }
            >
              R2 recovery:
              {" "}
              {backup.r2RecoveryState}

              {backup.r2RecoveryState === "verified" &&
                " · Separate archive downloaded and SHA-256 verified. Choose R2 recovered copy in Restore as new instance."}
            </p>
          )}

          {backup.r2RecoveryError && (
            <div className="error">
              {backup.r2RecoveryError}
            </div>
          )}

          {backup.r2RecoveredPath && (
            <label>
              Recovered R2 archive on VPS

              <input
                readOnly
                value={backup.r2RecoveredPath}
                onFocus={event =>
                  event.currentTarget.select()
                }
              />
            </label>
          )}
        </>
      )}
    </div>
  );
}