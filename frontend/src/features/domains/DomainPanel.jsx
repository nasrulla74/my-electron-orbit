import React, {
  useEffect,
  useRef,
  useState
} from "react";

import {
  Search,
  ShieldCheck,
  Clock3,
  ExternalLink,
  Trash2,
  X,
  Check,
  RefreshCw
} from "lucide-react";

import { IconButton } from "../recovery/RecoveryWorkspace.jsx";
import "../../styles/domain-panel.css";

async function request(promise) {
  const result = await promise;

  if (result.error) {
    throw new Error(result.error);
  }

  return result.data;
}

export default function DomainPanel({ instanceId }) {
  const [info, setInfo] = useState(null);
  const [checks, setChecks] = useState(null);

  const [form, setForm] = useState({
    domain: "orbit.maladiwabeach.com",
    email: "",
    agree: false
  });

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");

  const [review, setReview] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);

  const initialized = useRef(false);

  useEffect(() => {
    let stopped = false;
    let timer;

    async function poll() {
      if (document.hidden) {
        timer = setTimeout(poll, 7000);
        return;
      }

      try {
        const value = await request(
          window.orbit.servers.domainStatus(instanceId)
        );

        if (!stopped) {
          setInfo(value);
          setLoadError("");

          if (!initialized.current) {
            initialized.current = true;

            if (value.settings?.domain) {
              setForm(current => ({
                ...current,
                domain: value.settings.domain,
                email: value.settings.email || ""
              }));
            }
          }
        }
      } catch (err) {
        if (!stopped) {
          setLoadError(err.message);
        }
      } finally {
        if (!stopped) {
          timer = setTimeout(poll, 7000);
        }
      }
    }

    if (!busy) poll();

    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [instanceId, busy, refreshKey]);

  const working =
    busy ||
    ["queued", "running"].includes(info?.job?.state);

  async function check() {
    setBusy(true);
    setError("");
    setChecks(null);

    try {
      setChecks(await request(
        window.orbit.servers.checkDomain({
          id: instanceId,
          domain: form.domain
        })
      ));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function perform() {
    setBusy(true);
    setError("");

    try {
      const action =
        review === "remove"
          ? "removeDomain"
          : "setupDomain";

      await request(
        window.orbit.servers[action]({
          id: instanceId,
          ...form,
          confirmation
        })
      );

      setInfo(current => ({
        ...current,
        job: {
          state: "queued",
          phase: "Queued"
        }
      }));

      setReview("");
      setChecks(null);
      setConfirmation("");

      setForm(current => ({
        ...current,
        agree: false
      }));
    } catch (err) {
      setError(
        err.message +
        " Refresh job status before retrying."
      );
    } finally {
      setBusy(false);
    }
  }

  async function renew() {
    setBusy(true);
    setError("");

    try {
      await request(
        window.orbit.servers.testDomainRenewal(instanceId)
      );

      setInfo(current => ({
        ...current,
        job: {
          state: "queued",
          phase: "Renewal test queued"
        }
      }));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function open() {
    try {
      await request(
        window.orbit.servers.openDomain(instanceId)
      );
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <section className="srv-panel orb-domain">
      <div className="odoo-heading">
        <div>
          <h3>Domain & HTTPS</h3>
          <p>
            Publish this instance through an HTTPS reverse proxy.
          </p>
        </div>

        <div className="orb-actions">
          <IconButton
            label="Refresh domain status"
            disabled={working}
            onClick={() =>
              setRefreshKey(value => value + 1)
            }
          >
            <RefreshCw size={15}/>
          </IconButton>

          {info?.settings?.enabled && (
            <>
              <IconButton
                label="Test certificate renewal"
                disabled={working || Boolean(loadError)}
                onClick={renew}
              >
                <Clock3 size={15}/>
              </IconButton>

              <IconButton
                label="Open HTTPS domain"
                onClick={open}
              >
                <ExternalLink size={15}/>
              </IconButton>

              <IconButton
                label="Remove domain route"
                disabled={working || Boolean(loadError)}
                onClick={() => {
                  setReview("remove");
                  setConfirmation("");
                  setError("");
                }}
              >
                <Trash2 size={15}/>
              </IconButton>
            </>
          )}
        </div>
      </div>

      {loadError && (
        <div className="error">
          {loadError} Displayed status may be stale.
        </div>
      )}

      {error && !review && (
        <div className="error" role="alert">
          {error}
        </div>
      )}

      {info?.settings?.enabled && (
        <div className="srv-notice">
          <strong>
            https://{info.settings.domain}
          </strong>

          <p>
            Origin TLS:{" "}
            {info.tlsOk === true
              ? "verified"
              : "needs review"}

            {" · "}Renewal timer:{" "}
            {info.renewalActive ? "active" : "inactive"}

            {" · "}Certificate expires:{" "}
            {info.settings.expiresAt
              ? new Date(
                  info.settings.expiresAt * 1000
                ).toLocaleString()
              : "—"}
          </p>

          {info.tlsError && <p>{info.tlsError}</p>}
        </div>
      )}

      <form onSubmit={event => {
        event.preventDefault();
        setError("");
        setReview("setup");
      }}>
        <label>
          Domain
          <input
            value={form.domain}
            disabled={
              working ||
              Boolean(info?.settings?.enabled)
            }
            onChange={event => {
              setForm(current => ({
                ...current,
                domain: event.target.value
              }));

              setChecks(null);
            }}
            placeholder="orbit.maladiwabeach.com"
            required
          />
        </label>

        <label>
          Certificate contact email
          <input
            type="email"
            value={form.email}
            disabled={working}
            onChange={event =>
              setForm(current => ({
                ...current,
                email: event.target.value
              }))
            }
            required
          />
        </label>

        <p className="odoo-muted">
          For initial setup, use Cloudflare DNS only
          (gray cloud). Allow inbound TCP 80 and 443
          in your VPS and provider firewalls.
          After HTTPS succeeds, Cloudflare can use
          Full (strict).
        </p>

        <label className="orb-domain-agree">
          <input
            type="checkbox"
            checked={form.agree}
            disabled={working}
            onChange={event =>
              setForm(current => ({
                ...current,
                agree: event.target.checked
              }))
            }
            required
          />
          I accept the Let's Encrypt subscriber agreement.
          This domain will appear in public certificate
          transparency logs.
        </label>

        <p className="odoo-muted">
          Agreement: https://letsencrypt.org/repository/
        </p>

        <div className="orb-actions">
          <IconButton
            label="Check DNS and readiness"
            disabled={
              working ||
              !info ||
              Boolean(loadError)
            }
            onClick={check}
          >
            <Search size={16}/>
          </IconButton>

          <button
            className="orb-icon orb-primary"
            title="Configure HTTPS"
            aria-label="Configure HTTPS"
            disabled={
              working ||
              !checks?.ready ||
              !form.agree ||
              Boolean(loadError)
            }
          >
            <ShieldCheck size={16}/>
          </button>
        </div>
      </form>

      {checks && (
        <div className={
          checks.ready ? "srv-notice" : "odoo-warning"
        }>
          <strong>{checks.message}</strong>

          <dl className="odoo-details">
            <dt>DNS addresses</dt>
            <dd>{checks.dns.addresses.join(", ")}</dd>

            <dt>VPS addresses</dt>
            <dd>{checks.dns.expected.join(", ")}</dd>

            <dt>HTTP backend</dt>
            <dd>127.0.0.1:{checks.httpPort}</dd>

            <dt>Websocket backend</dt>
            <dd>
              127.0.0.1:{checks.websocketPort}
              {" · "}{checks.workers} workers
            </dd>

            <dt>Nginx</dt>
            <dd>
              {checks.nginxInstalled
                ? "Installed"
                : "Will be installed"}
            </dd>

            <dt>Certbot</dt>
            <dd>
              {checks.certbotInstalled
                ? "Installed"
                : "Will be installed"}
            </dd>
          </dl>
        </div>
      )}

      {info?.job && (
        <div className="orb-domain-job">
          <strong>{info.job.state}</strong>
          <p>{info.job.phase}</p>

          {info.job.error && (
            <div className="error">
              {info.job.error}
            </div>
          )}

          {working && (
            <p>
              The job runs on the VPS,
              even when Orbit is closed.
            </p>
          )}
        </div>
      )}

      <p className="odoo-muted">
        Certificate renewal runs on the VPS.
        Database-manager HTTP routes are blocked.
        Restored test instances remain isolated.
      </p>

      {review && (
        <div className="srv-backdrop">
          <section
            className="srv-modal orb-delete"
            role="dialog"
            aria-modal="true"
            aria-labelledby="domain-review-title"
          >
            <h2 id="domain-review-title">
              {review === "remove"
                ? "Remove public domain route?"
                : "Configure HTTPS?"}
            </h2>

            <p>{form.domain}</p>

            {review === "remove" ? (
              <>
                <p>
                  Removes this instance's public Nginx route.
                  Odoo, its data, backups and certificate
                  files are kept.
                </p>

                <label>
                  Type {info?.settings?.domain} to confirm
                  <input
                    value={confirmation}
                    onChange={event =>
                      setConfirmation(event.target.value)
                    }
                    disabled={busy}
                  />
                </label>
              </>
            ) : (
              <p className="odoo-warning">
                Installs Nginx and Certbot if needed,
                uses ports 80/443, enables Odoo proxy mode,
                and restarts this Odoo instance once.
                Active users will be disconnected briefly.
                Certificate issuance may take several minutes.
              </p>
            )}

            {error && (
              <div className="error" role="alert">
                {error}
              </div>
            )}

            <div className="orb-actions">
              <IconButton
                label="Cancel domain action"
                disabled={busy}
                onClick={() => {
                  setReview("");
                  setError("");
                }}
              >
                <X size={16}/>
              </IconButton>

              <IconButton
                label={
                  review === "remove"
                    ? "Confirm domain removal"
                    : "Confirm HTTPS setup"
                }
                disabled={
                  busy ||
                  (
                    review === "remove" &&
                    confirmation !== info?.settings?.domain
                  )
                }
                onClick={perform}
              >
                <Check size={16}/>
              </IconButton>
            </div>
          </section>
        </div>
      )}
    </section>
  );
}