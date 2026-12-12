import React, { useEffect, useState } from 'react';
import {
  Download,
  ShieldCheck,
  X,
  RefreshCw,
  Container,
  CheckCircle2,
  History,
} from 'lucide-react';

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
    operations: [],
  });

  const [version, setVersion] = useState('16.0');
  const [report, setReport] = useState(null);
  const [busy, setBusy] = useState(false);
  const [confirmation, setConfirmation] = useState('');
  const [error, setError] = useState('');

  async function reloadCatalogue() {
    const data = await request(window.orbit.servers.runtimeCatalogue(serverId));

    setCatalogue(data);
  }

  useEffect(() => {
    let canceled = false;

    request(window.orbit.servers.runtimeCatalogue(serverId))
      .then((data) => {
        if (!canceled) setCatalogue(data);
      })
      .catch((error) => {
        if (!canceled) setError(error.message);
      });

    return () => {
      canceled = true;
    };
  }, [serverId]);

  async function check() {
    setBusy(true);
    setError('');

    try {
      const result = await request(window.orbit.servers.runtimeCheck(serverId));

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
    setError('');

    try {
      const result = await request(window.orbit.servers.runtimeAction(serverId, action, version));

      setReport(result);
      setConfirmation('');

      if (!result.success) {
        setError(result.error);
      }

      await reloadCatalogue();
    } catch (error) {
      setError(error.message + ' Remote work may still be running. Check before retrying.');
    } finally {
      setBusy(false);
    }
  }

  const info = report?.info;

  const eligible =
    report?.success &&
    info?.rootAccess &&
    info?.osId === 'ubuntu' &&
    ['22.04', '24.04'].includes(info?.osVersion);

  const dockerStatus = !info
    ? 'Not checked'
    : info.dockerReady
      ? 'Ready'
      : info.dockerInstalled
        ? 'Unavailable'
        : 'Not installed';

  return (
    <section className="orbit-runtime">
      {!confirmation && error && (
        <div className="error" role="alert">
          {error}
        </div>
      )}

      {/* Docker environment */}

      <div className="orbit-runtime-card">
        <div className="orbit-runtime-heading">
          <div className="orbit-runtime-title">
            <Container size={16} />
            <h3>Docker environment</h3>
          </div>

          <div className="orbit-runtime-actions">
            <span className="orbit-runtime-status">
              <span className={`orbit-runtime-dot ${info?.dockerReady ? 'ready' : ''}`} />
              {dockerStatus}
            </span>

            <button
              type="button"
              className="orbit-runtime-icon"
              title="Check server"
              aria-label="Check server"
              disabled={busy}
              onClick={check}
            >
              <RefreshCw size={15} className={busy && !confirmation ? 'animate-spin' : ''} />
            </button>

            <button
              type="button"
              className="orbit-runtime-button"
              disabled={busy || !eligible || info?.dockerReady}
              onClick={() => setConfirmation('install')}
            >
              <Container size={14} />
              Set up Docker
            </button>
          </div>
        </div>

        {info ? (
          <div className="orbit-runtime-properties">
            <span>Operating system</span>
            <strong>{info.os}</strong>

            <span>Architecture</span>
            <strong>{info.architecture}</strong>

            <span>CPU cores</span>
            <strong>{info.cores}</strong>

            <span>RAM</span>
            <strong>{gb(info.memoryBytes)}</strong>

            <span>Free disk</span>
            <strong>{gb(info.diskFreeBytes)}</strong>

            <span>Docker version</span>
            <strong>{info.dockerVersion || '—'}</strong>
          </div>
        ) : (
          <p className="orbit-runtime-muted">
            Check the server to retrieve Docker availability and system information.
          </p>
        )}

        {info?.dockerError && <p className="odoo-warning">{info.dockerError}</p>}
      </div>

      {/* Odoo image selection */}

      <div className="orbit-runtime-card">
        <div className="orbit-runtime-heading">
          <div className="orbit-runtime-title">
            <Download size={16} />
            <h3>Odoo images</h3>
          </div>

          <div className="orbit-runtime-actions">
            <select
              aria-label="Odoo Community version"
              value={version}
              onChange={(event) => setVersion(event.target.value)}
              disabled={busy}
            >
              {catalogue.versions.map((item) => (
                <option key={item} value={item}>
                  Odoo {item}
                </option>
              ))}
            </select>

            <button
              type="button"
              className="orbit-runtime-icon"
              title="Download and verify image"
              aria-label="Download and verify image"
              disabled={busy || !info?.dockerReady || !catalogue.versions.includes(version)}
              onClick={() => setConfirmation('image')}
            >
              <Download size={15} />
            </button>
          </div>
        </div>

        <p className="orbit-runtime-muted">
          Official Odoo Community images. Downloading an image does not create or start an instance.
        </p>

        <div className="orbit-runtime-table-wrapper">
          <table className="orbit-runtime-table">
            <thead>
              <tr>
                <th>Image</th>
                <th>Architecture</th>
                <th>Size</th>
                <th>Verified</th>
                <th>Status</th>
              </tr>
            </thead>

            <tbody>
              {catalogue.images.map((image) => (
                <tr key={image.version}>
                  <td>
                    <strong>Odoo {image.version}</strong>
                    <small title={image.digest}>
                      {image.digest ? `${image.digest.slice(0, 24)}...` : '—'}
                    </small>
                  </td>

                  <td>{image.architecture}</td>
                  <td>{gb(image.sizeBytes)}</td>

                  <td>{new Date(image.verifiedAt).toLocaleString()}</td>

                  <td>
                    <span className="orbit-runtime-status">
                      <span className="orbit-runtime-dot ready" />
                      Verified
                    </span>
                  </td>
                </tr>
              ))}

              {!catalogue.images.length && (
                <tr>
                  <td colSpan={5} className="orbit-runtime-empty">
                    No verified images recorded.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Operation history */}

      <div className="orbit-runtime-card">
        <div className="orbit-runtime-heading">
          <div className="orbit-runtime-title">
            <History size={16} />
            <h3>Operation history</h3>
          </div>

          <span className="orbit-runtime-muted">{catalogue.operations.length} records</span>
        </div>

        <div className="orbit-runtime-table-wrapper">
          <table className="orbit-runtime-table">
            <thead>
              <tr>
                <th>Operation</th>
                <th>Date</th>
                <th>Status</th>
              </tr>
            </thead>

            <tbody>
              {catalogue.operations.map((operation, index) => (
                <tr key={index}>
                  <td>
                    <strong>
                      {operation.action === 'image'
                        ? `Download Odoo ${operation.version}`
                        : 'Docker setup'}
                    </strong>

                    {operation.status !== 'completed' && <small>{operation.message}</small>}
                  </td>

                  <td>{new Date(operation.createdAt).toLocaleString()}</td>

                  <td>
                    <span className="orbit-runtime-status">
                      <span
                        className={`orbit-runtime-dot ${
                          operation.status === 'completed'
                            ? 'ready'
                            : operation.status === 'failed'
                              ? 'failed'
                              : ''
                        }`}
                      />
                      {operation.status}
                    </span>
                  </td>
                </tr>
              ))}

              {!catalogue.operations.length && (
                <tr>
                  <td colSpan={3} className="orbit-runtime-empty">
                    No setup operations recorded.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {(report?.steps?.length > 0 || report?.logPath) && (
          <details className="orbit-runtime-logs">
            <summary>Latest operation details</summary>

            {report?.steps?.map((step, index) => (
              <div key={index} className="orbit-runtime-log-item">
                <CheckCircle2 size={14} />
                <span>{step}</span>
              </div>
            ))}

            {report?.logPath && (
              <p className="orbit-runtime-muted">Server-side log: {report.logPath}</p>
            )}
          </details>
        )}
      </div>

      {/* Confirmation dialog */}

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
                {confirmation === 'install' ? 'Set up Docker?' : `Download Odoo ${version}?`}
              </h2>

              <button
                className="srv-icon-button"
                disabled={busy}
                aria-label="Close"
                onClick={() => setConfirmation('')}
              >
                <X size={16} />
              </button>
            </div>

            <p className="orbit-runtime-muted">
              {confirmation === 'install'
                ? 'Orbit will install Docker if absent, then enable and start its service.'
                : 'Orbit will download the official Odoo image and record its exact digest.'}
            </p>

            <p className="odoo-warning">
              {confirmation === 'install'
                ? 'Docker changes host networking and firewall rules. Use this on your testing VPS.'
                : 'This uses network bandwidth and disk space. Existing instances will not be updated.'}
            </p>

            {busy && (
              <div className="srv-notice" role="status">
                Working... this may take several minutes. Keep Orbit open on this screen.
              </div>
            )}

            {error && (
              <div className="error" role="alert">
                {error}
              </div>
            )}

            <div className="orbit-runtime-dialog-actions">
              <button
                className="orbit-runtime-button"
                disabled={busy}
                onClick={() => setConfirmation('')}
              >
                Cancel
              </button>

              <button
                className="orbit-runtime-button primary-action"
                disabled={busy}
                onClick={performAction}
              >
                {busy ? 'Working...' : 'Confirm'}
              </button>
            </div>
          </section>
        </div>
      )}
    </section>
  );
}
