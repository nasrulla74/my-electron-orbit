import React, { useEffect, useState } from 'react';
import { GitBranch, RefreshCw, Gauge, FileCode, KeyRound, Save } from 'lucide-react';

import PerformancePanel from '../performance/PerformancePanel.jsx';

async function request(promise) {
  const result = await promise;

  if (result.error) throw new Error(result.error);

  return result.data;
}

export default function InstanceSettingsPanel({ instanceId, version }) {
  const [tab, setTab] = useState('addons');
  const [settings, setSettings] = useState(null);
  const [content, setContent] = useState('');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [confirmation, setConfirmation] = useState('');

  const [password, setPassword] = useState('');
  const [repeatPassword, setRepeatPassword] = useState('');

  const [git, setGit] = useState({
    name: '',
    url: '',
    branch: version || '16.0',
    commit: '',
    username: 'x-access-token',
    token: '',
  });

  useEffect(() => {
    let canceled = false;

    setSettings(null);

    request(window.orbit.servers.instanceSettings(instanceId))
      .then((result) => {
        if (!canceled) {
          setSettings(result);
          setContent(result.config);
        }
      })
      .catch((error) => {
        if (!canceled) setError(error.message);
      });

    return () => {
      canceled = true;
    };
  }, [instanceId]);

  const dirty = settings && content !== settings.config;

  async function perform() {
    setBusy(true);
    setError('');
    setNotice('');

    try {
      let result;

      if (confirmation === 'reload') {
        result = await request(window.orbit.servers.instanceSettings(instanceId));
      } else if (confirmation === 'clone') {
        result = await request(
          window.orbit.servers.cloneInstanceAddons({
            id: instanceId,
            ...git,
          }),
        );

        setGit((current) => ({
          ...current,
          token: '',
        }));
      } else if (confirmation === 'save') {
        result = await request(
          window.orbit.servers.saveInstanceConfig({
            id: instanceId,
            content,
            revision: settings.revision,
          }),
        );
      } else if (confirmation === 'master') {
        result = await request(
          window.orbit.servers.resetInstanceMaster({
            id: instanceId,
            password,
            revision: settings.revision,
          }),
        );

        setPassword('');
        setRepeatPassword('');
      }

      setSettings(result);
      setContent(result.config);

      setNotice(result.message || 'Settings reloaded.');

      setConfirmation('');
    } catch (error) {
      setError(
        error.message + ' Reload settings before retrying if the operation may have started.',
      );
    } finally {
      setBusy(false);
    }
  }

  function field(key, value) {
    setGit((current) => ({
      ...current,
      [key]: value,
    }));
  }

  const settingsTabs = [
    {
      id: 'addons',
      label: 'Git repositories',
      icon: GitBranch,
    },
    {
      id: 'performance',
      label: 'Performance',
      icon: Gauge,
    },
    {
      id: 'configuration',
      label: 'Configuration',
      icon: FileCode,
    },
    {
      id: 'master password',
      label: 'Master password',
      icon: KeyRound,
    },
  ];
  return (
    <section className="orbit-runtime-card orbit-settings">
      <div className="orbit-runtime-heading">
        <div className="orbit-runtime-title">
          <h3>Instance settings</h3>

          {dirty && <span className="orbit-settings-unsaved">Unsaved changes</span>}
        </div>

        <button
          className="orbit-runtime-icon"
          title="Reload settings"
          aria-label="Reload settings"
          disabled={busy}
          onClick={() => {
            setError('');
            setConfirmation('reload');
          }}
        >
          <RefreshCw size={15} />
        </button>
      </div>
      {!confirmation && error && (
        <div className="error" role="alert">
          {error}
        </div>
      )}

      {notice && (
        <div className="srv-notice" role="status">
          {notice}
        </div>
      )}

      <nav
        className="orbit-instance-tabs orbit-settings-tabs"
        aria-label="Instance settings sections"
      >
        {settingsTabs.map((item) => {
          const Icon = item.icon;

          return (
            <button
              key={item.id}
              className={tab === item.id ? 'selected' : ''}
              aria-pressed={tab === item.id}
              disabled={busy}
              onClick={() => setTab(item.id)}
            >
              <Icon size={14} />
              {item.label}
            </button>
          );
        })}
      </nav>

      <div className="orbit-settings-content">
        {dirty && (
          <p className="odoo-warning">
            Unsaved configuration changes. Save or reload before cloning addons or resetting the
            master password.
          </p>
        )}

        {!settings && !error && <p className="odoo-muted">Loading settings…</p>}

        {settings && tab === 'addons' && (
          <>
            <h4 className="orbit-settings-section-title">Add Git repository</h4>

            <form
              className="orbit-settings-form"
              onSubmit={(event) => {
                event.preventDefault();
                setError('');
                setConfirmation('clone');
              }}
            >
              <label>
                Repository name
                <input
                  value={git.name}
                  onChange={(e) => field('name', e.target.value)}
                  placeholder="custom_addons"
                  pattern="[a-z][a-z0-9_-]{2,39}"
                  required
                />
              </label>

              <label>
                HTTPS Git URL
                <input
                  type="url"
                  value={git.url}
                  onChange={(e) => field('url', e.target.value)}
                  placeholder="https://github.com/organisation/addons.git"
                  required
                />
              </label>

              <label>
                Branch
                <input
                  value={git.branch}
                  onChange={(e) => field('branch', e.target.value)}
                  required
                />
              </label>

              <label>
                Exact commit — optional
                <input
                  value={git.commit}
                  onChange={(e) => field('commit', e.target.value)}
                  placeholder="Full 40-character commit hash"
                  pattern="[a-fA-F0-9]{40}"
                />
              </label>

              <details className="settings-private">
                <summary>Private repository credentials</summary>

                <label>
                  Git username
                  <input
                    value={git.username}
                    onChange={(e) => field('username', e.target.value)}
                    autoComplete="off"
                  />
                </label>

                <label>
                  Access token
                  <input
                    type="password"
                    value={git.token}
                    onChange={(e) => field('token', e.target.value)}
                    autoComplete="off"
                  />
                </label>

                <p className="odoo-muted">
                  Used for this clone only. The token is not saved in the repository URL or Orbit’s
                  database.
                </p>
              </details>

              <div className="orbit-settings-form-actions">
                <button
                  type="submit"
                  className="orbit-runtime-button primary-action"
                  disabled={busy || dirty}
                >
                  <GitBranch size={14} />
                  Review clone
                </button>
              </div>
            </form>

            <p className="odoo-muted">
              Choose the branch and commit compatible with your production Odoo version. Cloning
              does not install modules or their Python/system dependencies.
            </p>

            <div className="orbit-runtime-card">
              <div className="orbit-runtime-heading">
                <div className="orbit-runtime-title">
                  <GitBranch size={15} />
                  <h3>Repositories</h3>
                </div>

                <span className="orbit-runtime-muted">{settings.repositories.length} records</span>
              </div>

              <div className="orbit-runtime-table-wrapper">
                <table className="orbit-runtime-table">
                  <thead>
                    <tr>
                      <th>Repository</th>
                      <th>Branch</th>
                      <th>Commit</th>
                      <th>Modules</th>
                    </tr>
                  </thead>

                  <tbody>
                    {settings.repositories.map((repo) => (
                      <tr key={repo.name}>
                        <td>
                          <strong>{repo.name}</strong>
                          <small>{repo.url}</small>

                          <details className="orbit-repository-paths">
                            <summary>Repository paths</summary>

                            {repo.paths.map((path) => (
                              <small key={path}>{path}</small>
                            ))}
                          </details>
                        </td>

                        <td>{repo.branch}</td>

                        <td>
                          <code title={repo.commit}>{repo.commit?.slice(0, 12) || '—'}</code>
                        </td>

                        <td>{repo.modules.length}</td>
                      </tr>
                    ))}

                    {!settings.repositories.length && (
                      <tr>
                        <td colSpan={4} className="orbit-runtime-empty">
                          No Git repositories configured.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}

        {settings && tab === 'performance' && (
          <PerformancePanel
            key={instanceId}
            instanceId={instanceId}
            version={version}
            settings={settings}
            disabled={busy || Boolean(dirty)}
            onBusyChange={setBusy}
            onSaved={(result) => {
              setSettings(result);
              setContent(result.config);
              setNotice(result.message || 'Performance readings refreshed.');
            }}
          />
        )}

        {settings && tab === 'configuration' && (
          <>
            <p className="odoo-warning">
              Keep __ORBIT_KEEP_EXISTING_SECRET__ unchanged. Credential fields are masked. Database
              wiring, data directory, and mapped ports are protected.
            </p>

            <textarea
              className="settings-config"
              spellCheck={false}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              maxLength={131072}
              rows={22}
              aria-label="Odoo configuration"
              disabled={busy}
            />

            <p className="odoo-muted">
              All configuration sections and parameters are shown. This editor normalizes INI
              formatting and removes comments. Saving creates a protected configuration backup. It
              does not restart Odoo.
            </p>

            <button
              className="orbit-runtime-button primary-action"
              disabled={busy || !dirty}
              onClick={() => {
                setError('');
                setConfirmation('save');
              }}
            >
              <Save size={14} />
              Review configuration save
            </button>
          </>
        )}

        {settings && tab === 'master password' && (
          <form
            className="orbit-settings-form orbit-password-form"
            onSubmit={(event) => {
              event.preventDefault();

              if (password !== repeatPassword) {
                setError('Passwords do not match.');
                return;
              }

              setError('');
              setConfirmation('master');
            }}
          >
            <p className="odoo-muted">
              This changes Odoo’s database-manager master password, not the administrator login
              password or PostgreSQL password.
            </p>

            <label>
              New master password
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                minLength={12}
                maxLength={200}
                autoComplete="new-password"
                required
              />
            </label>

            <label>
              Confirm password
              <input
                type="password"
                value={repeatPassword}
                onChange={(e) => setRepeatPassword(e.target.value)}
                minLength={12}
                maxLength={200}
                autoComplete="new-password"
                required
              />
            </label>

            <div className="orbit-settings-form-actions">
              <button type="submit" className="orbit-runtime-button" disabled={busy || dirty}>
                <KeyRound size={14} />
                Review password reset
              </button>
            </div>
          </form>
        )}
      </div>
      {confirmation && (
        <div className="srv-backdrop">
          <section
            className="srv-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="settings-confirm-title"
          >
            <h2 id="settings-confirm-title">Confirm {confirmation}</h2>

            {confirmation === 'reload' ? (
              <p className="odoo-warning">
                Reload from the VPS? Any unsaved editor changes will be discarded.
              </p>
            ) : (
              <p className="odoo-warning">
                This changes the instance’s files on the testing VPS. Cloning installs Git if it is
                missing. Odoo will not restart automatically. Use its Restart control afterward to
                apply changes.
              </p>
            )}

            {confirmation === 'clone' && (
              <p className="odoo-muted">
                {git.url}
                <br />
                Branch: {git.branch}
                <br />
                Commit: {git.commit || 'Current branch head'}
              </p>
            )}

            {confirmation === 'master' && (
              <p className="odoo-muted">The new password is saved as a PBKDF2-SHA512 hash.</p>
            )}

            {error && (
              <div className="error" role="alert">
                {error}
              </div>
            )}

            {busy && <p className="odoo-muted">Working… keep this screen open.</p>}

            <div className="srv-form-actions">
              <button className="secondary" disabled={busy} onClick={() => setConfirmation('')}>
                Cancel
              </button>

              <button className="primary" disabled={busy || Boolean(error)} onClick={perform}>
                {busy ? 'Working…' : 'Confirm'}
              </button>
            </div>
          </section>
        </div>
      )}
    </section>
  );
}
