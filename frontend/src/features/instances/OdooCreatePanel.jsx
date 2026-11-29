import React, { useEffect, useState } from "react";
import { Plus, X, ShieldCheck, Trash2 } from "lucide-react";
import ContainerInstancePage from "./ContainerInstancePage.jsx";
import InstanceErrorBoundary from "../../components/InstanceErrorBoundary.jsx";
import DeleteInstanceDialog from "./DeleteInstanceDialog.jsx";
import "../../styles/recovery-workspace.css";


async function request(promise) {
  const result = await promise;

  if (result.error) throw new Error(result.error);
  return result.data;
}

const initialForm = {
  name: "",
  version: "16.0",
  adminLogin: "admin",
  adminPassword: "",
  masterPassword: ""
};

export default function OdooCreatePanel({ serverId }) {
  const [instances, setInstances] = useState([]);
  const [images, setImages] = useState([]);
  const [form, setForm] = useState({ ...initialForm });
  const [open, setOpen] = useState(false);
  const [review, setReview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);
  const [openedId, setOpenedId] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [showDeleted, setShowDeleted] = useState(false);

  async function reload() {
    const [rows, catalogue] = await Promise.all([
      request(window.orbit.servers.containerInstances(serverId)),
      request(window.orbit.servers.runtimeCatalogue(serverId))
    ]);

    setInstances(rows);
    setImages(catalogue.images);

    return catalogue.images;
  }

  useEffect(() => {
    reload().catch(error => setError(error.message));
  }, [serverId]);

  async function openWizard() {
    setError("");
    setResult(null);

    try {
      const available = await reload();

      if (!available.length) {
        throw new Error(
          "Download and verify an Odoo image in the deployment panel first."
        );
      }

      setForm({
        ...initialForm,
        version: available.some(image => image.version === "16.0")
          ? "16.0"
          : available[0].version
      });

      setReview(false);
      setOpen(true);
    } catch (error) {
      setError(error.message);
    }
  }

  function change(key, value) {
    setForm(current => ({
      ...current,
      [key]: value
    }));
  }

  async function createInstance() {
    setBusy(true);
    setError("");

    try {
      const outcome = await request(
        window.orbit.servers.createContainerInstance({
          serverId,
          ...form
        })
      );

      setResult(outcome);
      setOpen(false);
      setReview(false);
      setForm({ ...initialForm });

      if (!outcome.success) {
        setError(
          outcome.error +
          " Resources were preserved for inspection."
        );
      }

      await reload();
    } catch (error) {
      setError(
        error.message +
        " Installation may have started. Do not immediately create a duplicate."
      );
    } finally {
      setBusy(false);
    }
  }

     if (openedId) {
    const backToInstances = () => {
      setOpenedId(null);

      reload().catch(error => {
        setError(error.message);
      });
    };

    return (
      <InstanceErrorBoundary
        key={openedId}
        onBack={backToInstances}
      >
        <ContainerInstancePage
          instanceId={openedId}
          onBack={backToInstances}
        />
      </InstanceErrorBoundary>
    );
  }

  return (
    <section className="odoo-panel">
      <div className="odoo-heading">
        <div>
          <h3>Container instances</h3>
          <p>
            Independent Odoo installations with private database storage.
          </p>
        </div>

        <button
          className="srv-add"
          title="Create Odoo instance"
          aria-label="Create Odoo instance"
          onClick={openWizard}
          disabled={busy}
        >
          <Plus size={22} />
        </button>
      </div>

      {!open && error && (
        <div className="error" role="alert">{error}</div>
      )}

      {result?.success && (
        <div className="srv-notice" role="status">
          Instance created. Odoo’s login page passed its health check.
        </div>
      )}

      {result?.steps?.length > 0 && (
        <div className="odoo-setup-results">
          {result.steps.map(step => (
            <div key={step}>
              <ShieldCheck size={17} />
              <span>{step}</span>
            </div>
          ))}
        </div>
      )}

        <label className="odoo-muted">
  <input
    type="checkbox"
    style={{ width: "auto", marginRight: 6 }}
    checked={showDeleted}
    onChange={event =>
      setShowDeleted(event.target.checked)
    }
  />
  Show deleted
</label>

{deleteTarget && (
  <DeleteInstanceDialog
    instance={deleteTarget}
    onClose={() => {
      setDeleteTarget(null);
      reload().catch(err => setError(err.message));
    }}
    onDeleted={() => {
      setDeleteTarget(null);
      reload().catch(err => setError(err.message));
    }}
  />
)}

      <div className="odoo-table-wrap">
        <table className="odoo-table">
          <thead>
            <tr>
              <th>Instance</th>
              <th>Version</th>
              <th>Installation status</th>
              <th>Local HTTP port</th>
              <th></th>
            </tr>
          </thead>

          <tbody>
            {instances
  .filter(instance =>
    showDeleted || instance.status !== "deleted"
  )
  .map(instance => (
              <tr key={instance.id}>
                <td>
                  <button
                                  className="odoo-instance-link"
                                  disabled={
  !instance.metadata.httpPort &&
  !["deleted", "deletion-unknown"].includes(instance.status)
}
                                  onClick={() => setOpenedId(instance.id)}
                                >
                                  {instance.name}
                                </button>
                  <small>
                    {instance.metadata.applicationContainer}
                  </small>

                  {instance.message && (
                    <small>{instance.message}</small>
                  )}

                  <small>
                    Log: /opt/orbit/instances/
                    {instance.id}/install.log
                  </small>
                </td>

                <td>{instance.version}</td>
                <td>{instance.status}</td>

                <td>
                  {instance.status !== "deleted" && instance.metadata.httpPort
                    ? `127.0.0.1:${instance.metadata.httpPort}`
                    : "—"}
                </td>
                <td>
  {instance.status !== "deleted" && (
    <button
      className="orb-icon orb-danger"
      title={`Delete ${instance.name}`}
      aria-label={`Delete ${instance.name}`}
      disabled={busy}
      onClick={() => setDeleteTarget(instance)}
    >
      <Trash2 size={14}/>
    </button>
  )}
</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {!instances.length && (
        <p className="odoo-muted">
          No container instances yet. Click + to create one.
        </p>
      )}

      <p className="odoo-muted">
        “Ready” records successful installation, not continuous monitoring.
        These instances are separate from systemd-discovered installations.
      </p>

      {open && (
        <div className="srv-backdrop">
          <section
            className="srv-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="create-instance-title"
          >
            <div className="srv-heading">
              <h2 id="create-instance-title">
                {review ? "Review installation" : "Create Odoo instance"}
              </h2>

              <button
                className="srv-icon-button"
                aria-label="Close"
                disabled={busy}
                onClick={() => {
                  setOpen(false);
                  setForm({ ...initialForm });
                  setError("");
                }}
              >
                <X size={20} />
              </button>
            </div>

            {error && (
              <div className="error" role="alert">{error}</div>
            )}

            {!review ? (
              <form onSubmit={event => {
                event.preventDefault();
                setReview(true);
              }}>
                <label>
                  Instance name
                  <input
                    value={form.name}
                    onChange={e => change("name", e.target.value)}
                    placeholder="migration-test-v16"
                    pattern="[a-z][a-z0-9-]{2,39}"
                    minLength={3}
                    maxLength={40}
                    required
                  />
                </label>

                <label>
                  Verified Odoo version
                  <select
                    value={form.version}
                    onChange={e => change("version", e.target.value)}
                  >
                    {images.map(image => (
                      <option key={image.version} value={image.version}>
                        Odoo {image.version} Community
                      </option>
                    ))}
                  </select>
                </label>

                <label>
                  Administrator login
                  <input
                    value={form.adminLogin}
                    onChange={e => change("adminLogin", e.target.value)}
                    maxLength={150}
                    autoComplete="off"
                    required
                  />
                </label>

                <label>
                  Administrator password
                  <input
                    type="password"
                    value={form.adminPassword}
                    onChange={e => change("adminPassword", e.target.value)}
                    minLength={12}
                    maxLength={200}
                    autoComplete="new-password"
                    required
                  />
                </label>

                <label>
                  Database-manager master password
                  <input
                    type="password"
                    value={form.masterPassword}
                    onChange={e => change("masterPassword", e.target.value)}
                    minLength={12}
                    maxLength={200}
                    pattern="[A-Za-z0-9!@$^*_=+.-]{12,200}"
                    autoComplete="new-password"
                    required
                  />
                </label>

                <p className="odoo-muted">
                  Master password: use letters, numbers, or
                  ! @ $ ^ * _ = + . -
                  <br />
                  Keep both passwords in your password manager.
                </p>

                <button className="primary">
                  Review installation
                </button>
              </form>
            ) : (
              <>
                <dl className="odoo-details">
                  <dt>Name</dt>
                  <dd>{form.name}</dd>

                  <dt>Version</dt>
                  <dd>Odoo {form.version} Community</dd>

                  <dt>Database</dt>
                  <dd>Dedicated PostgreSQL 15 container</dd>

                  <dt>Storage</dt>
                  <dd>Separate database and filestore volumes</dd>

                  <dt>Access</dt>
                  <dd>Automatically assigned localhost-only ports</dd>

                  <dt>Admin login</dt>
                  <dd>{form.adminLogin}</dd>
                </dl>

                <p className="odoo-warning">
                  This creates a new empty test instance.
                  It does not restore or modify your production database.
                  Keep Orbit open until installation finishes.
                </p>

                {busy && (
                  <div className="srv-notice" role="status">
                    Creating the database and Odoo instance.
                    This can take several minutes.
                    Results appear when installation finishes.
                  </div>
                )}

                <div className="srv-form-actions">
                  <button
                    className="secondary"
                    disabled={busy}
                    onClick={() => setReview(false)}
                  >
                    Back
                  </button>

                  <button
                    className="primary"
                    disabled={busy}
                    onClick={createInstance}
                  >
                    {busy ? "Installing…" : "Create instance"}
                  </button>
                </div>
              </>
            )}
          </section>
        </div>
      )}
    </section>
  );
}