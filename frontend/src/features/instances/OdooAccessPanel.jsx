import React, { useEffect, useState } from "react";

import {
  ExternalLink,
  Unplug,
  ShieldCheck
} from "lucide-react";

async function request(promise) {
  const result = await promise;

  if (result.error) throw new Error(result.error);

  return result.data;
}

export default function OdooAccessPanel({
  instanceId,
  disabled
}) {
  const [tunnel, setTunnel] = useState({
    connected: false,
    url: ""
  });

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let canceled = false;
    let timer;

    async function refresh() {
      try {
        const result = await request(
          window.orbit.servers.odooTunnelStatus(instanceId)
        );

        if (!canceled) setTunnel(result);
      } catch {
        if (!canceled) {
          setTunnel({
            connected: false,
            url: ""
          });
        }
      } finally {
        if (!canceled) {
          timer = setTimeout(refresh, 10000);
        }
      }
    }

    if (!busy) refresh();

    return () => {
      canceled = true;
      clearTimeout(timer);
    };
  }, [instanceId, busy]);

  async function openOdoo() {
    setBusy(true);
    setError("");

    try {
      setTunnel(await request(
        window.orbit.servers.openOdoo(instanceId)
      ));
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }

  async function closeTunnel() {
    setBusy(true);
    setError("");

    try {
      setTunnel(await request(
        window.orbit.servers.closeOdoo(instanceId)
      ));
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="srv-panel odoo-access-panel">
      <div className="odoo-heading">
        <div>
          <h3>Browser access</h3>

          <p>
            <ShieldCheck size={14} />
            {" "}
            {tunnel.connected
              ? "Private SSH tunnel connected"
              : "Open a private SSH tunnel using your saved server connection."}
          </p>
        </div>

        <div className="odoo-operation-buttons">
          <button
            className="primary"
            disabled={busy || disabled}
            onClick={openOdoo}
          >
            <ExternalLink size={16} />

            {busy ? "Please wait…" : "Open Odoo"}
          </button>

          {tunnel.connected && (
            <button
              className="secondary"
              disabled={busy}
              onClick={closeTunnel}
            >
              <Unplug size={16} />
              Close tunnel
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="error" role="alert">
          {error}
        </div>
      )}

      {tunnel.connected && (
        <label>
          Local browser address

          <input
            aria-label="Local Odoo URL"
            readOnly
            value={tunnel.url}
            onFocus={event =>
              event.currentTarget.select()
            }
          />
        </label>
      )}

      <p className="odoo-muted">
        Keep Orbit running while using this address.
        Leaving this screen keeps the tunnel open.
        Closing the tunnel, logging out, or quitting Orbit
        disconnects browser access without stopping Odoo.
      </p>
    </section>
  );
}