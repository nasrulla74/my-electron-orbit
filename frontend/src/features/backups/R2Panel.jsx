import React, { useEffect, useState } from "react";

async function request(promise) {
  const result = await promise;

  if (result.error) {
    throw new Error(result.error);
  }

  return result.data;
}

export default function R2Panel({
  instanceId,
  onStatusChange
}) {
  const [info, setInfo] = useState(null);

  const [form, setForm] = useState({
    enabled: true,
    endpoint: "",
    bucket: "",
    accessKey: "",
    secretKey: "",
    password: ""
  });

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");

  useEffect(() => {
    let stopped = false;
    let initialized = false;
    let timer;

    async function refresh() {
      if (document.hidden) {
        timer = setTimeout(refresh, 5000);
        return;
      }

      try {
        const result = await request(
          window.orbit.servers.r2Status(instanceId)
        );

        if (!stopped) {
          setInfo(result);
          onStatusChange(result);
          setLoadError("");

          if (!initialized) {
            if (result.configured) {
              setForm(current => ({
                ...current,
                enabled: result.enabled,
                endpoint: result.endpoint,
                bucket: result.bucket
              }));
            }

            initialized = true;
          }
        }
      } catch (error) {
        if (!stopped) {
          setLoadError(error.message);
        }
      } finally {
        if (!stopped) {
          timer = setTimeout(refresh, 5000);
        }
      }
    }

    refresh();

    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [instanceId, onStatusChange]);

  function change(key, value) {
    setForm(current => ({
      ...current,
      [key]: value
    }));
  }

  const running = [
    "queued",
    "running"
  ].includes(info?.state);

  async function save(event) {
    event.preventDefault();

    setBusy(true);
    setError("");

    try {
      await request(
        window.orbit.servers.saveR2(
          instanceId,
          form
        )
      );

      const pending = {
        ...info,
        state: "queued",
        phase: "R2 configuration queued",
        error: ""
      };

      setInfo(pending);
      onStatusChange(pending);

      setForm(current => ({
        ...current,
        accessKey: "",
        secretKey: "",
        password: ""
      }));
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
      <h3>
        Encrypted offsite backups — Cloudflare R2
      </h3>

      <p className="odoo-muted">
        Once enabled, new completed backups are encrypted,
        uploaded, then downloaded from R2 to verify their
        SHA-256. Uploads run on the VPS while Orbit is closed.
      </p>

      {loadError && (
        <div className="error">{loadError}</div>
      )}

      {error && (
        <div className="error">{error}</div>
      )}

      {info?.error && (
        <div className="error">{info.error}</div>
      )}

      {info?.phase && (
        <p className="odoo-muted">
          R2 job: {info.state}
          {" · "}
          {info.phase}
        </p>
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
            disabled={busy || running}
          />

          Enable R2 copies for new backups
        </label>

        <label>
          R2 S3 API endpoint

          <input
            value={form.endpoint}
            placeholder="https://ACCOUNT_ID.r2.cloudflarestorage.com"
            onChange={event =>
              change("endpoint", event.target.value)
            }
            readOnly={Boolean(info?.configured)}
            disabled={busy || running}
            required
          />
        </label>

        <label>
          R2 bucket

          <input
            value={form.bucket}
            onChange={event =>
              change("bucket", event.target.value)
            }
            readOnly={Boolean(info?.configured)}
            disabled={busy || running}
            required
          />
        </label>

        <label>
          S3 Access Key ID

          <input
            type="password"
            autoComplete="new-password"
            value={form.accessKey}
            onChange={event =>
              change("accessKey", event.target.value)
            }
            required={!info?.configured}
            disabled={busy || running}
          />
        </label>

        <label>
          S3 Secret Access Key

          <input
            type="password"
            autoComplete="new-password"
            value={form.secretKey}
            onChange={event =>
              change("secretKey", event.target.value)
            }
            required={!info?.configured}
            disabled={busy || running}
          />
        </label>

        <label>
          Restic encryption password

          <input
            type="password"
            autoComplete="new-password"
            minLength={20}
            value={form.password}
            onChange={event =>
              change("password", event.target.value)
            }
            required={!info?.configured}
            disabled={busy || running}
          />
        </label>

        <p className="odoo-warning">
          Save this encryption password outside the VPS
          before connecting. It is required for recovery
          and will not be shown again. When editing an
          existing configuration, leave secret fields
          blank to keep their saved values.
        </p>

        <button
          className="primary"
          title="Save and connect R2"
aria-label="Save and connect R2"
          disabled={
            busy ||
            running ||
            !info ||
            Boolean(loadError)
          }
        >
          {busy || running
            ? "Working on VPS…"
            : "Save and connect R2"}
        </button>
      </form>

      {info?.configured && (
        <>
          <p className="srv-notice">
            R2 copies:
            {" "}
            {info.enabled ? "enabled" : "disabled"}.
            {" "}
            Credentials are stored in root-only files
            on the VPS.
          </p>

          <label>
            Repository — save this with your recovery password

            <input
              readOnly
              value={info.repository}
              onFocus={event =>
                event.currentTarget.select()
              }
            />
          </label>

          <label>
            Repository ID

            <input
              readOnly
              value={info.repoId}
              onFocus={event =>
                event.currentTarget.select()
              }
            />
          </label>
        </>
      )}

      <p className="odoo-muted">
        R2 snapshots are retained; this version does not
        automatically delete offsite history. Pending or
        failed R2 copies are protected from local scheduled
        retention while R2 is enabled.
      </p>
    </section>
  );
}