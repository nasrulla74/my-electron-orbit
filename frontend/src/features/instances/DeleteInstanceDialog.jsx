import React, { useEffect, useState } from "react";
import { Check, RefreshCw, Trash2, X } from "lucide-react";
import { IconButton } from "../recovery/RecoveryWorkspace.jsx";

export default function DeleteInstanceDialog({
  instance,
  onClose,
  onDeleted
}) {
  const [plan, setPlan] = useState(null);
  const [removeData, setRemoveData] = useState(false);
  const [confirmation, setConfirmation] = useState("");

  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [key, setKey] = useState(0);

  useEffect(() => {
    let stopped = false;

    setLoading(true);
    setPlan(null);
    setError("");

    window.orbit.servers.instanceDeletePlan(
      instance.id,
      removeData
    ).then(result => {
      if (result.error) throw new Error(result.error);
      if (!stopped) setPlan(result.data);
    }).catch(err => {
      if (!stopped) setError(err.message);
    }).finally(() => {
      if (!stopped) setLoading(false);
    });

    return () => {
      stopped = true;
    };
  }, [instance.id, removeData, key]);

  async function remove(event) {
    event.preventDefault();
    setBusy(true);
    setError("");

    try {
      const result =
        await window.orbit.servers.deleteContainerInstance({
          id: instance.id,
          removeData,
          confirmation,
          fingerprint: plan.fingerprint
        });

      if (result.error) throw new Error(result.error);

      onDeleted();
    } catch (err) {
      setPlan(null);

      setError(
        err.message +
        " Refresh this review before retrying. " +
        "Deletion may have partially completed."
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="srv-backdrop">
      <section
        className="srv-modal orb-delete"
        role="dialog"
        aria-modal="true"
        aria-labelledby="delete-instance-title"
      >
        <div className="odoo-heading">
          <h2 id="delete-instance-title">
            Delete {instance.name}?
          </h2>

          <div className="orb-actions">
            <IconButton
              label="Refresh deletion review"
              disabled={busy || loading}
              onClick={() => setKey(value => value + 1)}
            >
              <RefreshCw size={15}/>
            </IconButton>

            <IconButton
              label="Cancel deletion"
              disabled={busy}
              onClick={onClose}
            >
              <X size={15}/>
            </IconButton>
          </div>
        </div>

        {loading && <p>Checking resources on the VPS…</p>}

        {error && (
          <div className="error" role="alert">{error}</div>
        )}

        <form onSubmit={remove}>
          <p>
            Stops this instance and removes its Odoo/PostgreSQL
            containers, private networks and access services.
            Active users will be disconnected.
          </p>

          <label>
            <input
              type="checkbox"
              checked={removeData}
              disabled={busy || loading}
              onChange={event =>
                setRemoveData(event.target.checked)
              }
            />
            Permanently delete database and filestore volumes
          </label>

          <p className="odoo-warning">
            {removeData
              ? "Database and attachment storage will be permanently erased."
              : "Database and filestore volumes will be kept on " +
                "the VPS and continue using disk space."}
          </p>

          {plan && (
            <>
              <h4>Resources to remove</h4>

              <ul>
                {[
                  ...plan.containers,
                  ...plan.networks,
                  ...(removeData ? plan.volumes : [])
                ].map(item => (
                  <li key={item.name}>
                    <code>{item.name}</code>
                  </li>
                ))}
              </ul>

              {!plan.containers.length &&
                !plan.networks.length && (
                <p>No application containers or networks remain.</p>
              )}

              <h4>Always preserved</h4>

              <ul>
                {plan.preserved.map(value => (
                  <li key={value}>
                    <Check size={12}/> {value}
                  </li>
                ))}
              </ul>
            </>
          )}

            {plan?.domainRoute?.enabled && (
  <p>
    HTTPS route will be removed:{" "}
    {plan.domainRoute.domain || "this instance"}.
    Certificate files are kept.
  </p>
)}

          <label>
            Type {instance.name} to confirm

            <input
              autoComplete="off"
              value={confirmation}
              disabled={busy || !plan}
              onChange={event =>
                setConfirmation(event.target.value)
              }
              required
            />
          </label>

          <p>
            Backup history stays available under “Show deleted”
            in the instance list.
          </p>

          {busy && (
            <p role="status">
              Deleting… keep Orbit open.
              Other instances are not changed.
            </p>
          )}

          <button
            className="orb-icon orb-danger"
            title="Confirm instance deletion"
            aria-label="Confirm instance deletion"
            disabled={
              busy ||
              loading ||
              !plan ||
              confirmation !== instance.name
            }
          >
            <Trash2 size={17}/>
          </button>
        </form>
      </section>
    </div>
  );
}