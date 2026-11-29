import React, { useEffect, useState } from "react";

import {
  ArrowLeft,
  RefreshCw,
  Play,
  Square,
  RotateCw
} from "lucide-react";

import "../../styles/odoo.css";

async function request(promise) {
  const result = await promise;

  if (result.error) {
    throw new Error(result.error);
  }

  return result.data;
}

export default function OdooInstancePage({
  instanceId,
  onBack
}) {
  const [data, setData] = useState(null);
  const [tab, setTab] = useState("dashboard");
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [updated, setUpdated] = useState(null);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    let canceled = false;
    let timer;

    async function refresh() {
      if (document.hidden) {
        timer = setTimeout(refresh, 15000);
        return;
      }

      setRefreshing(true);

      try {
        const result = await request(
          window.orbit.servers.odooDetails(instanceId)
        );

        if (!canceled) {
          setData(result);
          setUpdated(new Date());
          setError("");
        }
      } catch (error) {
        if (!canceled) setError(error.message);
      } finally {
        if (!canceled) {
          setRefreshing(false);
          timer = setTimeout(refresh, 15000);
        }
      }
    }

    // Pause polling while the operator confirms or executes a change.
    if (!busy && !confirmation) {
      refresh();
    }

    return () => {
      canceled = true;
      clearTimeout(timer);
    };
  }, [instanceId, refreshKey, busy, confirmation]);

  async function performAction() {
    const action = confirmation;

    setBusy(true);
    setError("");
    setNotice("");

    try {
      const result = await request(
        window.orbit.servers.odooAction(instanceId, action)
      );

      setData(result);
      setUpdated(new Date());
      setConfirmation("");

      if (result.live.operationError) {
        setError(result.live.operationError);
      } else {
        setNotice(
          `${action[0].toUpperCase() + action.slice(1)} command completed.`
        );
      }
    } catch (error) {
      setError(
        `${error.message} Refresh the service status before retrying.`
      );
    } finally {
      setBusy(false);
    }
  }

  const instance = data?.instance;
  const live = data?.live;
  const properties = live?.properties || {};
  const active = properties.ActiveState === "active";

  return (
    <section>
      <button
        className="srv-back"
        onClick={onBack}
        disabled={busy}
      >
        <ArrowLeft size={16} />
        Back to instances
      </button>

      <div className="srv-heading">
        <div>
          <h2>
            {instance?.domain || instance?.service || "Odoo instance"}
          </h2>

          {instance && (
            <p>
              {instance.server.name} · {instance.service}
            </p>
          )}
        </div>

        <div className="odoo-operation-buttons">
          <button
            className="srv-icon-button"
            title="Refresh"
            aria-label="Refresh instance"
            disabled={busy || refreshing}
            onClick={() => setRefreshKey(value => value + 1)}
          >
            <RefreshCw size={18} />
          </button>

          <button
            className="secondary"
            disabled={busy || refreshing || !data || Boolean(error)}
            onClick={() => {
              setError("");
              setConfirmation(active ? "stop" : "start");
            }}
          >
            {active ? <Square size={15} /> : <Play size={15} />}
            {active ? "Stop" : "Start"}
          </button>

          <button
            className="secondary"
            disabled={busy || refreshing || !data || Boolean(error)}
            onClick={() => {
              setError("");
              setConfirmation("restart");
            }}
          >
            <RotateCw size={15} />
            Restart
          </button>
        </div>
      </div>

      <div className="srv-status">
        <span
          className={
            error
              ? "srv-dot offline"
              : active
                ? "srv-dot"
                : "srv-dot pending"
          }
        />

        {error
          ? "Check failed or operation returned an error"
          : properties.ActiveState || "Checking service…"}

        {properties.SubState && (
          <span>· {properties.SubState}</span>
        )}
      </div>

      {!confirmation && error && (
        <div className="error" role="alert">{error}</div>
      )}

      {notice && (
        <div className="srv-notice" role="status">{notice}</div>
      )}

      <div className="odoo-tabs">
        {["dashboard", "logs", "history"].map(name => (
          <button
            key={name}
            className={tab === name ? "selected" : ""}
            onClick={() => setTab(name)}
          >
            {name[0].toUpperCase() + name.slice(1)}
          </button>
        ))}
      </div>

      {!data && !error && (
        <p className="odoo-muted">Loading instance…</p>
      )}

      {data && tab === "dashboard" && (
        <div className="srv-panel">
          {live.statusError && (
            <div className="error">{live.statusError}</div>
          )}

          <dl className="odoo-details">
            <dt>Service</dt>
            <dd>{instance.service}</dd>

            <dt>Load state</dt>
            <dd>{properties.LoadState || "Unknown"}</dd>

            <dt>Current state</dt>
            <dd>
              {properties.ActiveState || "Unknown"}
              {" / "}
              {properties.SubState || "Unknown"}
            </dd>

            <dt>Main process ID</dt>
            <dd>{properties.MainPID || "—"}</dd>

            <dt>Service user</dt>
            <dd>{properties.User || "root"}</dd>

            <dt>Active since</dt>
            <dd>{properties.ActiveEnterTimestamp || "—"}</dd>

            <dt>Last result</dt>
            <dd>{properties.Result || "—"}</dd>

            <dt>Odoo version</dt>
            <dd>{instance.details.version}</dd>

            <dt>Workers</dt>
            <dd>{instance.details.workers || "Unknown"}</dd>

            <dt>Configuration</dt>
            <dd>{instance.details.configPath || "Not detected"}</dd>

            <dt>HTTP port</dt>
            <dd>{instance.details.port || "Unknown"}</dd>

            <dt>Domain</dt>
            <dd>{instance.domain || "Not configured in Orbit"}</dd>
          </dl>

          <p className="odoo-muted">
            Service state refreshes every 15 seconds.
            Version and configuration values come from the last registration.
            An active service does not by itself confirm the Odoo website is healthy.
          </p>
        </div>
      )}

      {data && tab === "logs" && (
        <div className="srv-panel">
          <div className="odoo-log-heading">
            <h3>Recent service logs</h3>
            <span>Latest 100 journal entries</span>
          </div>

          {live.logsWarning && (
            <p className="odoo-warning">{live.logsWarning}</p>
          )}

          <pre className="odoo-logs">
            {live.logs || "No accessible journal entries."}
          </pre>

          <p className="odoo-muted">
            Refreshed snapshots, not a continuous terminal stream.
            Logs may contain application data; review before sharing.
          </p>
        </div>
      )}

      {data && tab === "history" && (
        <div className="srv-panel">
          <div className="odoo-table-wrap">
            <table className="odoo-table">
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Action</th>
                  <th>Result</th>
                </tr>
              </thead>

              <tbody>
                {data.history.map(operation => (
                  <tr key={operation.id}>
                    <td>
                      {new Date(
                        operation.created_at
                      ).toLocaleString()}
                    </td>

                    <td>{operation.action}</td>

                    <td>
                      {operation.status}
                      <small>{operation.message}</small>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {!data.history.length && (
            <p className="odoo-muted">
              No operations have been recorded.
            </p>
          )}
        </div>
      )}

      {updated && (
        <p className="odoo-muted">
          {refreshing ? "Refreshing…" : "Last checked:"}
          {" "}
          {updated.toLocaleTimeString()}
        </p>
      )}

      {confirmation && (
        <div className="srv-backdrop">
          <section
            className="srv-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="odoo-action-title"
          >
            <h2 id="odoo-action-title">
              {confirmation[0].toUpperCase() +
                confirmation.slice(1)} Odoo?
            </h2>

            <p className="odoo-muted">
              This will {confirmation} the remote service
              {" "}
              <strong>{instance?.service}</strong>
              {" "}
              on {instance?.server.name}.
            </p>

            {confirmation !== "start" && (
              <p className="odoo-warning">
                Active users and background jobs may be interrupted.
              </p>
            )}

            {error && (
              <div className="error" role="alert">{error}</div>
            )}

            <div className="srv-form-actions">
              <button
                className="secondary"
                disabled={busy}
                onClick={() => {
                  setConfirmation("");
                  setError("");
                }}
              >
                Cancel
              </button>

              <button
                className="primary"
                disabled={busy}
                onClick={performAction}
              >
                {busy
                  ? "Working…"
                  : `Confirm ${confirmation}`}
              </button>
            </div>
          </section>
        </div>
      )}
    </section>
  );
}