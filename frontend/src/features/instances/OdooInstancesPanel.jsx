import React, { useEffect, useState } from "react";
import { Search, Plus, RefreshCw, X } from "lucide-react";
import OdooInstancePage from "./OdooInstancePage.jsx";
import "../../styles/odoo.css";

async function request(promise) {
  const result = await promise;

  if (result.error) {
    throw new Error(result.error);
  }

  return result.data;
}

export default function OdooInstancesPanel({ serverId }) {
  const [saved, setSaved] = useState([]);
  const [discovered, setDiscovered] = useState(null);
  const [warnings, setWarnings] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [selected, setSelected] = useState(null);
  const [domain, setDomain] = useState("");
  const [openedId, setOpenedId] = useState(null);

  async function reload() {
    const rows = await request(
      window.orbit.servers.listOdoo(serverId)
    );

    setSaved(rows);
  }

  useEffect(() => {
    let canceled = false;

    request(window.orbit.servers.listOdoo(serverId))
      .then(rows => {
        if (!canceled) setSaved(rows);
      })
      .catch(error => {
        if (!canceled) setError(error.message);
      });

    return () => {
      canceled = true;
    };
  }, [serverId]);

  async function discover() {
    setBusy(true);
    setError("");
    setNotice("");

    try {
      const result = await request(
        window.orbit.servers.discoverOdoo(serverId)
      );

      setDiscovered(result.instances);
      setWarnings([
        ...result.warnings,
        ...(result.limited
          ? ["Discovery was limited to the first 40 services."]
          : [])
      ]);
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }

  function selectInstance(instance) {
    const existing = saved.find(
      row => row.service === instance.service
    );

    setSelected(instance);
    setDomain(existing?.domain || "");
    setError("");
  }

  async function register(event) {
    event.preventDefault();
    setBusy(true);
    setError("");

    try {
      await request(
        window.orbit.servers.registerOdoo({
          serverId,
          service: selected.service,
          domain
        })
      );

      await reload();

      setSelected(null);
      setNotice("Instance registered in Orbit.");
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }

if (openedId) {
  return (
    <OdooInstancePage
      instanceId={openedId}
      onBack={() => setOpenedId(null)}
    />
  );
}

  return (
    <section className="odoo-panel">
      <div className="odoo-heading">
        <div>
          <h3>Odoo instances</h3>
          <p>Discover existing systemd installations.</p>
        </div>

        <button
          className="secondary odoo-discover"
          onClick={discover}
          disabled={busy}
        >
          {discovered ? (
            <RefreshCw size={16} />
          ) : (
            <Search size={16} />
          )}

          {busy ? "Please wait…" : "Discover"}
        </button>
      </div>

      {!selected && error && (
        <div className="error" role="alert">{error}</div>
      )}

      {notice && (
        <div className="srv-notice" role="status">
          {notice}
        </div>
      )}

      <div className="odoo-table-wrap">
        <table className="odoo-table">
          <thead>
            <tr>
              <th>Registered instance</th>
              <th>Version</th>
              <th>Last recorded status</th>
              <th>Workers</th>
            </tr>
          </thead>

          <tbody>
            {saved.map(instance => (
              <tr key={instance.id}>
                <td>
                  <button
  className="odoo-instance-link"
  onClick={() => setOpenedId(instance.id)}
>
  {instance.domain || instance.service}
</button>
                  <small>{instance.service}</small>
                  <small>
                    Checked: {
                      new Date(instance.updatedAt).toLocaleString()
                    }
                  </small>
                </td>

                <td>{instance.details.version}</td>

                <td>{instance.details.status}</td>

                <td>{instance.details.workers || "Unknown"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {!saved.length && (
        <p className="odoo-muted">
          No instances registered yet. Click Discover to inspect
          this server.
        </p>
      )}

      {discovered !== null && (
        <div className="odoo-results">
          <h4>Discovery results</h4>

          {!discovered.length && (
            <p className="odoo-muted">
              No matching systemd services were found.
              Docker installations and services without “odoo”
              in their name or description need another discovery method.
            </p>
          )}

          {discovered.map(instance => (
            <article
              className="odoo-discovery-card"
              key={instance.service}
            >
              <div className="odoo-result-heading">
                <div>
                  <strong>{instance.service}</strong>
                  <p>{instance.description}</p>
                </div>

                <button
                  className="srv-icon-button"
                  title="Register or update instance"
                  aria-label={`Register ${instance.service}`}
                  onClick={() => selectInstance(instance)}
                  disabled={busy}
                >
                  <Plus size={18} />
                </button>
              </div>

              <dl className="odoo-details">
                <dt>Status</dt>
                <dd>{instance.status}</dd>

                <dt>Version</dt>
                <dd>{instance.version}</dd>

                <dt>Edition</dt>
                <dd>{instance.edition}</dd>

                <dt>Service user</dt>
                <dd>{instance.runUser}</dd>

                <dt>HTTP port</dt>
                <dd>{instance.port || "Unknown"}</dd>

                <dt>Workers</dt>
                <dd>{instance.workers || "Unknown"}</dd>

                <dt>Configuration</dt>
                <dd>{instance.configPath || "Not detected"}</dd>

                <dt>Addons paths</dt>
                <dd>{instance.addonsPath || "Not detected"}</dd>
              </dl>

              {instance.warning && (
                <p className="odoo-warning">
                  {instance.warning}
                </p>
              )}
            </article>
          ))}

          {warnings.map((warning, index) => (
            <p className="odoo-warning" key={index}>
              {warning}
            </p>
          ))}
        </div>
      )}

      {selected && (
        <div className="srv-backdrop">
          <section
            className="srv-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="odoo-register-title"
          >
            <div className="srv-heading">
              <h2 id="odoo-register-title">
                Register instance
              </h2>

              <button
                className="srv-icon-button"
                aria-label="Close"
                disabled={busy}
                onClick={() => {
                  setSelected(null);
                  setError("");
                }}
              >
                <X size={20} />
              </button>
            </div>

            {error && (
              <div className="error" role="alert">{error}</div>
            )}

            <p className="odoo-muted">{selected.service}</p>

            <form onSubmit={register}>
              <label>
                Existing domain — optional
                <input
                  value={domain}
                  onChange={event => setDomain(event.target.value)}
                  placeholder="odoo.example.com"
                  maxLength={253}
                  disabled={busy}
                />
              </label>

              <p className="odoo-muted">
                Saves the instance in Orbit. No remote settings
                will be changed.
              </p>

              <button className="primary" disabled={busy}>
                {busy ? "Checking and saving…" : "Save instance"}
              </button>
            </form>
          </section>
        </div>
      )}
    </section>
  );
}