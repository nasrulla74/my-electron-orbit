import React, { useEffect, useState } from 'react';
import { GitBranch, RefreshCw } from 'lucide-react';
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

  return (
    <section className="srv-panel">
      <div className="odoo-heading">
        <div>
          <h3>Instance settings</h3>
          <p>Git addons, configuration, and master password.</p>
        </div>

        <button
          className="srv-icon-button"
          title="Reload settings"
          aria-label="Reload settings"
          disabled={busy}
          onClick={() => {
            setError('');
            setConfirmation('reload');
          }}
        >
          <RefreshCw size={18} />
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

      <div className="odoo-tabs">
        {['addons', 'performance', 'configuration', 'master password'].map((name) => (
          <button
            key={name}
            disabled={busy}
            className={tab === name ? 'selected' : ''}
            onClick={() => setTab(name)}
          >
            {name[0].toUpperCase() + name.slice(1)}
          </button>
        ))}
      </div>

      {dirty && (
        <p className="odoo-warning">
          Unsaved configuration changes. Save or reload before cloning addons or resetting the
          master password.
        </p>
      )}

      {!settings && !error && <p className="odoo-muted">Loading settings…</p>}

      {settings && tab === 'addons' && (
        <>
          <form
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

            <button className="primary" disabled={busy || dirty}>
              <GitBranch size={16} />
              Review clone
            </button>
          </form>

          <p className="odoo-muted">
            Choose the branch and commit compatible with your production Odoo version. Cloning does
            not install modules or their Python/system dependencies.
          </p>

          {settings.repositories.map((repo) => (
            <article className="odoo-discovery-card" key={repo.name}>
              <strong>{repo.name}</strong>

              <p className="odoo-muted">{repo.url}</p>

              <code className="settings-commit">{repo.commit}</code>

              <p className="odoo-muted">
                Branch: {repo.branch}
                {' · '}
                Detected modules: {repo.modules.length}
              </p>

              {repo.paths.map((path) => (
                <p className="odoo-muted" key={path}>
                  {path}
                </p>
              ))}
            </article>
          ))}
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
            className="primary"
            disabled={busy || !dirty}
            onClick={() => {
              setError('');
              setConfirmation('save');
            }}
          >
            Review configuration save
          </button>
        </>
      )}

      {settings && tab === 'master password' && (
        <form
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

          <button className="primary" disabled={busy || dirty}>
            Review password reset
          </button>
        </form>
      )}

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
