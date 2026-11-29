import React, { useState } from "react";
import { ShieldCheck, Settings2, X } from "lucide-react";

async function request(promise) {
  const result = await promise;

  if (result.error) throw new Error(result.error);
  return result.data;
}

function gb(bytes) {
  return `${((bytes || 0) / 1024 ** 3).toFixed(1)} GB`;
}

export default function OdooSetupPanel({ serverId }) {
  const [report, setReport] = useState(null);
  const [busy, setBusy] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState("");

  async function checkServer() {
    setBusy(true);
    setError("");

    try {
      const data = await request(
        window.orbit.servers.odooPreflight(serverId)
      );

      setReport(data);

      if (!data.success) {
        setError(data.error);
      }
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }

  async function prepareServer() {
    setPreparing(true);
    setError("");

    try {
      const data = await request(
        window.orbit.servers.prepareOdoo16(serverId)
      );

      setReport(data);
      setConfirming(false);

      if (!data.success) {
        setError(data.error);
      }
    } catch (error) {
      setError(error.message);
    } finally {
      setPreparing(false);
    }
  }

  const info = report?.info;

  const eligible =
    report?.success &&
    info?.rootAccess &&
    info?.osId === "ubuntu" &&
    info?.osVersion === "22.04" &&
    !info?.odooServices?.length &&
    info?.diskFreeBytes >= 10 * 1024 ** 3;

  const prepared =
    report?.mode === "prepare" && report.success;

  return (
    <section className="odoo-panel">
      <div className="odoo-heading">
        <div>
          <h3>Odoo 16 setup</h3>
          <p>
            Stage 1 — prepare this VPS for installation and migration.
          </p>
        </div>

        <Settings2 size={23} />
      </div>

      {!confirming && error && (
        <div className="error" role="alert">{error}</div>
      )}

      <div className="srv-form-actions">
        <button
          className="secondary"
          disabled={busy || preparing}
          onClick={checkServer}
        >
          {busy ? "Checking…" : "Check server"}
        </button>

        <button
          className="primary"
          disabled={
            !eligible ||
            busy ||
            preparing ||
            prepared
          }
          onClick={() => setConfirming(true)}
        >
          {prepared
            ? "Preparation completed"
            : "Prepare server"}
        </button>
      </div>

      {preparing && (
        <div className="srv-notice" role="status">
          Installing prerequisites. This can take several minutes.
          Keep Orbit open on this screen.
          A summary will appear when the operation finishes.
        </div>
      )}

      {info && (
        <>
          <dl className="odoo-details">
            <dt>Operating system</dt>
            <dd>{info.os || "Unknown"}</dd>

            <dt>Root access</dt>
            <dd>{info.rootAccess ? "Available" : "Required"}</dd>

            <dt>CPU cores</dt>
            <dd>{info.cores}</dd>

            <dt>RAM</dt>
            <dd>{gb(info.memoryBytes)}</dd>

            <dt>Free disk</dt>
            <dd>{gb(info.diskFreeBytes)}</dd>

            <dt>Python</dt>
            <dd>{info.pythonVersion}</dd>

            <dt>PostgreSQL</dt>
            <dd>{info.postgresVersion || "Not installed"}</dd>

            <dt>Odoo user</dt>
            <dd>{info.account?.name || "Not created"}</dd>

            <dt>Odoo services</dt>
            <dd>
              {info.odooServices?.join(", ") || "None found"}
            </dd>
          </dl>

          {info.postgresClusters && (
            <pre className="odoo-logs">
              {info.postgresClusters}
            </pre>
          )}
        </>
      )}

      {report?.steps?.length > 0 && (
        <div className="odoo-setup-results">
          {report.steps.map(step => (
            <div key={step}>
              <ShieldCheck size={17} />
              <span>{step}</span>
            </div>
          ))}
        </div>
      )}

      {prepared && (
        <div className="srv-notice">
          Server preparation completed.
          Odoo itself is not installed or running yet.
        </div>
      )}

      {report?.logPath && (
        <p className="odoo-muted">
          Installation log on VPS: {report.logPath}
        </p>
      )}

      {confirming && (
        <div className="srv-backdrop">
          <section
            className="srv-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="odoo-prepare-title"
          >
            <div className="srv-heading">
              <h2 id="odoo-prepare-title">
                Prepare this VPS?
              </h2>

              <button
                className="srv-icon-button"
                aria-label="Close"
                disabled={preparing}
                onClick={() => setConfirming(false)}
              >
                <X size={20} />
              </button>
            </div>

            <p className="odoo-muted">
              Orbit will install PostgreSQL and build dependencies,
              create the odoo16 Linux account, and create application
              and backup directories.
            </p>

            <p className="odoo-warning">
              Run this on the fresh destination VPS, not production.
              Installed packages are not automatically removed if
              a later step fails.
            </p>

            {error && (
              <div className="error" role="alert">{error}</div>
            )}

            {preparing && (
              <p className="odoo-muted">
                Preparing the server… keep this window open.
              </p>
            )}

            <div className="srv-form-actions">
              <button
                className="secondary"
                disabled={preparing}
                onClick={() => setConfirming(false)}
              >
                Cancel
              </button>

              <button
                className="primary"
                disabled={preparing}
                onClick={prepareServer}
              >
                {preparing ? "Installing…" : "Confirm preparation"}
              </button>
            </div>
          </section>
        </div>
      )}
    </section>
  );
}