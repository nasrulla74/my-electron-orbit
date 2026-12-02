import React, { useEffect, useState } from 'react';
import { Plus, X, GitBranch, Search } from 'lucide-react';
import AddonFilePreview from './AddonFilePreview.jsx';
import AddonDeployment from './AddonDeployment.jsx';

async function request(promise) {
  const result = await promise;
  if (result.error) throw new Error(result.error);
  return result.data;
}

export default function AddonsPanel({ instanceId, version }) {
  const defaults = {
    name: '',
    url: '',
    branch: version || '16.0',
    commit: '',
    username: 'x-access-token',
    token: '',
  };

  const [repositories, setRepositories] = useState([]);
  const [search, setSearch] = useState('');
  const [form, setForm] = useState(defaults);
  const [opened, setOpened] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [reviewed, setReviewed] = useState(false);
  const [revision, setRevision] = useState(null);

  useEffect(() => {
    let canceled = false;

    request(window.orbit.servers.instanceSettings(instanceId))
      .then((result) => {
        if (canceled) return;
        setRepositories(result.repositories || []);
        setLoaded(true);
      })
      .catch((err) => {
        if (!canceled) setError(err.message);
      });

    return () => {
      canceled = true;
    };
  }, [instanceId]);

  async function connect(event) {
    event.preventDefault();
    if (!reviewed || busy) return;

    setBusy(true);
    setError('');
    setNotice('');

    try {
      const result = await request(
        window.orbit.servers.cloneInstanceAddons({
          id: instanceId,
          ...form,
        }),
      );
      setRepositories(result.repositories || []);
      setNotice(result.message || 'Repository connected.');
      setForm(defaults);
      setReviewed(false);
      setOpened(false);
    } catch (err) {
      setError(err.message + ' Reload this tab and check the repository list before retrying.');
    } finally {
      setForm((current) => ({ ...current, token: '' }));
      setBusy(false);
    }
  }

  async function checkRevision(repo) {
    setBusy(true);
    setError('');
    setNotice('');
    setRevision(null);
    setOpened(false);
    setReviewed(false);
    setForm((current) => ({ ...current, token: '' }));

    try {
      const result = await request(window.orbit.servers.checkAddonRevision(instanceId, repo.name));

      setRevision({
        ...result,
        checkedAt: new Date().toLocaleString(),
      });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const filteredRepositories = repositories.filter((repo) =>
    [repo.name, repo.url, repo.branch, repo.commit]
      .filter(Boolean)
      .join(' ')
      .toLowerCase()
      .includes(search.trim().toLowerCase()),
  );

  return (
    <section
      className={`orb-workspace orbit-addon-workspace ${opened || revision ? 'has-selection' : ''}`}
    >
      <div className="orb-main">
        <div className="orb-toolbar">
          <div className="orbit-backups-search">
            <Search size={14} />

            <input
              type="search"
              placeholder="Search repositories..."
              aria-label="Search repositories"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>

          <span className="orbit-directory-count">{filteredRepositories.length} repositories</span>

          <span className="orb-spacer" />
          <button
            className="orb-icon"
            title="Connect Git repository"
            aria-label="Connect Git repository"
            disabled={busy || !loaded}
            onClick={() => {
              setOpened(true);
              setError('');
            }}
          >
            <Plus size={16} />
          </button>
        </div>

        {error && <div className="error">{error}</div>}
        {notice && <div className="srv-notice">{notice}</div>}

        <table className="orbit-runtime-table">
          <thead>
            <tr>
              <th>Repository</th>
              <th>Branch</th>
              <th>Commit</th>
              <th>Modules</th>
              <th>Actions</th>
            </tr>
          </thead>

          <tbody>
            {filteredRepositories.map((repo) => (
              <tr
                key={repo.name}
                className={revision?.name === repo.name ? 'orbit-directory-selected' : ''}
              >
                <td>
                  <div className="orbit-repository-name">
                    <div className="orbit-repository-icon">
                      <GitBranch size={15} />
                    </div>

                    <div>
                      <strong>{repo.name}</strong>
                      <small>{repo.url}</small>
                    </div>
                  </div>
                </td>

                <td>{repo.branch}</td>

                <td title={repo.commit}>
                  <code>{repo.commit?.slice(0, 12) || '—'}</code>
                </td>

                <td>{repo.modules?.length || 0}</td>

                <td>
                  <button
                    className="orbit-runtime-icon"
                    type="button"
                    title="Check branch revision"
                    aria-label={`Check revision for ${repo.name}`}
                    disabled={busy || !loaded}
                    onClick={() => checkRevision(repo)}
                  >
                    <Search size={14} />
                  </button>
                </td>
              </tr>
            ))}

            {!filteredRepositories.length && (
              <tr>
                <td colSpan={5} className="orbit-runtime-empty">
                  {!loaded
                    ? 'Loading repositories...'
                    : search
                      ? 'No matching repositories.'
                      : 'No repositories connected.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
        <AddonDeployment
          instanceId={instanceId}
          revision={revision}
          version={version}
          onDeployed={async () => {
            const result = await request(window.orbit.servers.instanceSettings(instanceId));
            setRepositories(result.repositories || []);
            setRevision(null);
            setNotice('Deployment finished. Open Odoo and verify its workflows.');
          }}
        />
      </div>

      {!opened && revision && (
        <aside className="orb-drawer" aria-label="Revision details">
          <header>
            <h3>{revision.name}</h3>
            <button
              className="orb-icon"
              aria-label="Close revision details"
              onClick={() => setRevision(null)}
            >
              <X size={15} />
            </button>
          </header>

          <div className="orb-drawer-body">
            <p>Branch: {revision.branch}</p>
            <small>Checked: {revision.checkedAt}</small>

            <div className={revision.different ? 'odoo-warning' : 'srv-notice'}>
              {revision.different
                ? 'A different branch commit is available.'
                : 'The recorded commit matches the branch.'}
            </div>

            <div className="orb-field">
              <span>Recorded deployed commit</span>
              <code>{revision.currentCommit}</code>
            </div>

            <div className="orb-field">
              <span>Latest branch commit</span>
              <code>{revision.latestCommit}</code>
            </div>

            <AddonFilePreview revision={revision} />

            {revision.localChanges === true && (
              <p className="odoo-warning">
                Local addon files contain changes. Review and preserve them before updating.
              </p>
            )}

            {revision.localChanges === null && (
              <p className="odoo-warning">
                Local Git metadata is unavailable. Local changes could not be checked.
              </p>
            )}

            {revision.localCommit && revision.localCommit !== revision.currentCommit && (
              <p className="odoo-warning">
                The local checkout differs from Orbit's recorded commit.
              </p>
            )}

            <p className="odoo-muted">
              Revision check only. No addon files were updated, no modules were upgraded, and Odoo
              was not restarted.
            </p>
          </div>
        </aside>
      )}

      {opened && (
        <aside className="orb-drawer" aria-label="Connect repository">
          <header>
            <h3>Connect Git repository</h3>
            <button
              className="orb-icon"
              aria-label="Close repository form"
              disabled={busy}
              onClick={() => {
                setOpened(false);
                setReviewed(false);
                setForm(defaults);
              }}
            >
              <X size={15} />
            </button>
          </header>

          <form className="orb-drawer-body" onSubmit={connect}>
            {[
              ['name', 'Repository name', 'text', true],
              ['url', 'HTTPS Git URL', 'url', true],
              ['branch', 'Branch', 'text', true],
              ['commit', 'Full commit — optional', 'text', false],
              ['username', 'Git username — private repositories', 'text', false],
              ['token', 'Access token — private repositories', 'password', false],
            ].map(([key, label, type, required]) => (
              <label key={key}>
                {label}
                <input
                  type={type}
                  value={form[key]}
                  required={required}
                  disabled={busy}
                  autoComplete={key === 'token' ? 'new-password' : 'off'}
                  onChange={(event) => {
                    const value = event.target.value;
                    setForm((current) => ({ ...current, [key]: value }));
                    setReviewed(false);
                  }}
                />
              </label>
            ))}

            <p className="odoo-warning">
              This downloads addon source and saves its addon paths. Git may be installed if
              missing. Restart Odoo manually afterward. Database modules are not installed or
              upgraded.
            </p>

            <label style={{ display: 'flex', gap: 8 }}>
              <input
                type="checkbox"
                style={{ width: 'auto' }}
                checked={reviewed}
                disabled={busy}
                onChange={(event) => setReviewed(event.target.checked)}
              />
              I reviewed this repository and its Odoo version.
            </label>

            <button
              className="orb-icon"
              type="submit"
              title={busy ? 'Connecting…' : 'Connect repository'}
              aria-label="Connect repository"
              disabled={busy || !reviewed}
            >
              <GitBranch size={16} />
            </button>

            {busy && <p>Connecting… keep this screen open.</p>}
          </form>
        </aside>
      )}
    </section>
  );
}
