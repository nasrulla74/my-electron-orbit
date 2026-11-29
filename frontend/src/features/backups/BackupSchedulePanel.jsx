import React, { useEffect, useState } from "react";

async function request(promise) {
  const result = await promise;

  if (result.error) {
    throw new Error(result.error);
  }

  return result.data;
}

export default function BackupSchedulePanel({
  instanceId
}) {
  const [info, setInfo] = useState(null);

  const [form, setForm] = useState({
    enabled: false,
    time: "02:00",
    timezone: "Asia/Karachi",
    retain: 7
  });

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loadError, setLoadError] = useState("");

  useEffect(() => {
    let canceled = false;
    let initialized = false;
    let timer;

    async function refresh() {
      if (document.hidden) {
        timer = setTimeout(refresh, 15000);
        return;
      }

      try {
        const result = await request(
          window.orbit.servers.backupSchedule(
            instanceId
          )
        );

        if (!canceled) {
          setInfo(result);
          setLoadError("");

          if (!initialized) {
            setForm(result.settings);
            initialized = true;
          }
        }
      } catch (error) {
        if (!canceled) {
          setLoadError(error.message);
        }
      } finally {
        if (!canceled) {
          timer = setTimeout(refresh, 15000);
        }
      }
    }

    refresh();

    return () => {
      canceled = true;
      clearTimeout(timer);
    };
  }, [instanceId]);

  function change(key, value) {
    setForm(current => ({
      ...current,
      [key]: value
    }));
  }

  async function save(event) {
    event.preventDefault();

    setBusy(true);
    setError("");
    setNotice("");

    try {
      const result = await request(
        window.orbit.servers.saveBackupSchedule(
          instanceId,
          form
        )
      );

      setInfo(result);
      setForm(result.settings);

      setNotice(
        result.settings.enabled
          ? "Daily online backups enabled on the VPS."
          : "Schedule disabled. Existing archives were kept."
      );
    } catch (error) {
      setError(
        error.message +
        " Refresh status before retrying."
      );
    } finally {
      setBusy(false);
    }
  }

  async function runNow() {
    setBusy(true);
    setError("");
    setNotice("");

    try {
      await request(
        window.orbit.servers.runBackupSchedule(
          instanceId
        )
      );

      setNotice(
        "Scheduled backup requested. Its progress " +
        "will appear in the backup list below; " +
        "an overlapping run is skipped."
      );
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      className="srv-panel"
      style={{ margin: "18px 0" }}
    >
      <h3>Scheduled online backups</h3>

      <p className="odoo-muted">
        Runs daily on the VPS, even when Orbit is closed.
        A missed timer is run once after the VPS returns.
      </p>

      {loadError && (
        <div className="error">
          {loadError} Schedule status may be stale.
        </div>
      )}

      {error && (
        <div className="error" role="alert">
          {error}
        </div>
      )}

      {notice && (
        <div className="srv-notice" role="status">
          {notice}
        </div>
      )}

      <form onSubmit={save}>
        <label>
          <input
            type="checkbox"
            style={{
              width: "auto",
              marginRight: 8
            }}
            checked={form.enabled}
            onChange={event =>
              change("enabled", event.target.checked)
            }
            disabled={busy || !info}
          />
          Enable daily online backups
        </label>

        <label>
          Daily time

          <input
            type="time"
            value={form.time}
            onChange={event =>
              change("time", event.target.value)
            }
            disabled={busy || !info}
            required
          />
        </label>

        <label>
          Timezone

          <input
            value={form.timezone}
            onChange={event =>
              change("timezone", event.target.value)
            }
            placeholder="Asia/Karachi"
            disabled={busy || !info}
            required
          />
        </label>

        <label>
          Successful scheduled archives to retain

          <input
            type="number"
            min={2}
            max={60}
            step={1}
            value={form.retain}
            onChange={event =>
              change(
                "retain",
                Number(event.target.value)
              )
            }
            disabled={busy || !info}
            required
          />
        </label>

        <p className="odoo-warning">
          After a successful scheduled backup passes
          its restart check, older scheduled archives
          beyond this limit are deleted. Manual archives
          and the latest restore-verified scheduled
          archive are kept. Retention waits while a
          restore is using an archive.
        </p>

        <div className="srv-form-actions">
          <button
          title="Save schedule"
            aria-label="Save schedule"
            className="primary"
            disabled={
              busy ||
              !info ||
              Boolean(loadError)
            }
          >
            {busy ? "Working…" : "Save schedule"}
          </button>

          <button
            type="button"
            title="Run schedule now"
            aria-label="Run schedule now"
            className="secondary"
            disabled={
              busy ||
              !info?.settings.enabled ||
              Boolean(loadError)
            }
            onClick={runNow}
          >
            Run schedule now
          </button>
        </div>
      </form>

      {info && (
        <p className="odoo-muted">
          Saved schedule:
          {" "}
          {info.settings.enabled ? "enabled" : "disabled"}
          {" · "}
          Timer: {info.timerActive ? "active" : "inactive"}
          <br />
          Next run reported by VPS:
          {" "}
          {info.nextRun || "—"}
        </p>
      )}

      {info?.settings.enabled && !info.timerActive && (
        <p className="odoo-warning">
          The saved schedule is enabled, but the VPS
          timer is inactive. Save it again and review
          any reported error.
        </p>
      )}

      <h4>Schedule history</h4>

      <div className="odoo-table-wrap">
        <table className="odoo-table">
          <thead>
            <tr>
              <th>Time</th>
              <th>Result</th>
              <th>Details</th>
            </tr>
          </thead>

          <tbody>
            {(info?.events || []).map((event, index) => (
              <tr key={`${event.at}-${index}`}>
                <td>
                  {new Date(
                    event.at * 1000
                  ).toLocaleString()}
                </td>

                <td>{event.state}</td>

                <td>
                  {event.message}

                  {event.backupId && (
                    <small>{event.backupId}</small>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {info && !info.events.length && (
        <p className="odoo-muted">
          No schedule activity yet.
        </p>
      )}
    </section>
  );
}