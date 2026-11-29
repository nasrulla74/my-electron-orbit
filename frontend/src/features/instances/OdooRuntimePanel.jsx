import React, { useEffect, useState } from "react";
import { Download, ShieldCheck, X } from "lucide-react";

async function request(promise) {
  const result = await promise;

  if (result.error) throw new Error(result.error);
  return result.data;
}

function gb(bytes) {
  return `${((bytes || 0) / 1024 ** 3).toFixed(1)} GB`;
}

export default function OdooRuntimePanel({ serverId }) {
  const [catalogue, setCatalogue] = useState({
    versions: [],
    images: [],
    operations: []
  });

  const [version, setVersion] = useState("16.0");
  const [report, setReport] = useState(null);
  const [busy, setBusy] = useState(false);
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState("");

  async function reloadCatalogue() {
    const data = await request(
      window.orbit.servers.runtimeCatalogue(serverId)
    );

    setCatalogue(data);
  }

  useEffect(() => {
    let canceled = false;

    request(window.orbit.servers.runtimeCatalogue(serverId))
      .then(data => {
        if (!canceled) setCatalogue(data);
      })
      .catch(error => {
        if (!canceled) setError(error.message);
      });

    return () => {
      canceled = true;
    };
  }, [serverId]);

  async function check() {
    setBusy(true);
    setError("");

    try {
      const result = await request(
        window.orbit.servers.runtimeCheck(serverId)
      );

      setReport(result);

      if (!result.success) {
        setError(result.error);
      }

      await reloadCatalogue();
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }

  async function performAction() {
    const action = confirmation;

    setBusy(true);
    setError("");

    try {
      const result = await request(
        window.orbit.servers.runtimeAction(
          serverId,
          action,
          version
        )
      );

      setReport(result);
      setConfirmation("");

      if (!result.success) {
        setError(result.error);
      }

      await reloadCatalogue();
    } catch (error) {
      setError(
        error.message +
        " Remote work may still be running. Check before retrying."
      );
    } finally {
      setBusy(false);
    }
  }

  const info = report?.info;

  const eligible =
    report?.success &&
    info?.rootAccess &&
    info?.osId === "ubuntu" &&
    info?.osVersion === "22.04";

  const selectedImage = catalogue.images.find(
    image => image.version === version
  );

  return (
    <section className="odoo-panel">
      <div className="odoo-heading">
        <div>
          <h3>Odoo deployment</h3>
          <p>
            Prepare Docker and select an Odoo version.
            Each instance will have independent storage and configuration.
          </p>
        </div>

        <ShieldCheck size={24} />
      </div>

      {!confirmation && error && (
        <div className="error" role="alert">{error}</div>
      )}

      <div className="srv-form-actions">
        <button
          className="secondary"
          disabled={busy}
          onClick={check}
        >
          {busy && !confirmation ? "Checking…" : "Check server"}
        </button>

        <button
          className="primary"
          disabled={busy || !eligible || info?.dockerReady}
          onClick={() => setConfirmation("install")}
        >
          {info?.dockerReady ? "Docker ready" : "Set up Docker"}
        </button>
      </div>

      {info && (
        <dl className="odoo-details">
          <dt>Operating system</dt>
          <dd>{info.os}</dd>

          <dt>Architecture</dt>
          <dd>{info.architecture}</dd>

          <dt>CPU cores</dt>
          <dd>{info.cores}</dd>

          <dt>RAM</dt>
          <dd>{gb(info.memoryBytes)}</dd>

          <dt>Free disk</dt>
          <dd>{gb(info.diskFreeBytes)}</dd>

          <dt>Docker</dt>
          <dd>
            {info.dockerReady
              ? `Ready · ${info.dockerVersion}`
              : info.dockerInstalled
                ? "Installed, but daemon unavailable"
                : "Not installed"}
          </dd>
        </dl>
      )}

      {info?.dockerError && (
        <p className="odoo-warning">{info.dockerError}</p>
      )}

      <div className="runtime-version-row">
        <label>
          Odoo Community version
          <select
            value={version}
            onChange={event => setVersion(event.target.value)}
            disabled={busy}
          >
            {catalogue.versions.map(item => (
              <option key={item} value={item}>
                Odoo {item}
              </option>
            ))}
          </select>
        </label>

        <button
          className="secondary"
          disabled={busy || !info?.dockerReady}
          onClick={() => setConfirmation("image")}
        >
          <Download size={17} />
          Download & verify
        </button>
      </div>

      <p className="odoo-muted">
        Downloads the official Community image.
        Enterprise addons will be configured separately.
        Downloading does not create or start an instance.
      </p>

      {selectedImage && (
        <div className="runtime-image">
          <strong>Odoo {selectedImage.version} image recorded</strong>

          <span>
            {selectedImage.architecture}
            {" · "}
            {gb(selectedImage.sizeBytes)}
          </span>

          <code>{selectedImage.digest}</code>

          <small>
            Verified {
              new Date(
                selectedImage.verifiedAt
              ).toLocaleString()
            }
          </small>
        </div>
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

      {report?.logPath && (
        <p className="odoo-muted">
          Server-side log: {report.logPath}
        </p>
      )}

      {catalogue.operations.length > 0 && (
        <div className="runtime-history">
          <h4>Recent setup operations</h4>

          {catalogue.operations.map((operation, index) => (
            <div key={index}>
              <strong>
                {operation.action === "image"
                  ? `Download Odoo ${operation.version}`
                  : "Docker setup"}
              </strong>

              <span>{operation.status}</span>

              <small>
                {new Date(operation.createdAt).toLocaleString()}
              </small>

              {operation.status !== "completed" && (
                <p>{operation.message}</p>
              )}
            </div>
          ))}
        </div>
      )}

      {confirmation && (
        <div className="srv-backdrop">
          <section
            className="srv-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="runtime-confirm-title"
          >
            <div className="srv-heading">
              <h2 id="runtime-confirm-title">
                {confirmation === "install"
                  ? "Set up Docker?"
                  : `Download Odoo ${version}?`}
              </h2>

              <button
                className="srv-icon-button"
                disabled={busy}
                aria-label="Close"
                onClick={() => setConfirmation("")}
              >
                <X size={20} />
              </button>
            </div>

            <p className="odoo-muted">
              {confirmation === "install"
                ? "Orbit will install Docker if absent, then enable and start its service."
                : "Orbit will download the official Odoo image to this VPS and record its exact digest."}
            </p>

            <p className="odoo-warning">
              {confirmation === "install"
                ? "Docker changes host networking and firewall rules. Use this on your testing VPS."
                : "This uses network bandwidth and disk space. Existing instances will not be updated."}
            </p>

            {busy && (
              <div className="srv-notice" role="status">
                Working… this may take several minutes.
                Keep Orbit open on this screen.
              </div>
            )}

            {error && (
              <div className="error" role="alert">{error}</div>
            )}

            <div className="srv-form-actions">
              <button
                className="secondary"
                disabled={busy}
                onClick={() => setConfirmation("")}
              >
                Cancel
              </button>

              <button
                className="primary"
                disabled={busy}
                onClick={performAction}
              >
                {busy ? "Working…" : "Confirm"}
              </button>
            </div>
          </section>
        </div>
      )}
    </section>
  );
}