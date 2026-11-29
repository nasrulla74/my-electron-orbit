import InvoiceImportPage from './features/invoices/InvoiceImportPage.jsx';
import FamilyWorkspace from './features/family/FamilyWorkspace.jsx';
import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';

import {
  Orbit,
  House,
  MessageSquare,
  Hash,
  Library,
  Code2,
  CalendarClock,
  History,
  ArrowRight,
  LogOut,
  ShieldCheck,
  Sparkles,
  Settings,
  Server,
} from 'lucide-react';

import './styles/styles.css';
import LibraryPage from './features/library/library.jsx';
import PythonWorkspace from './features/python/PythonWorkspace.jsx';
import ServersPage from './features/servers/ServersPage.jsx';
import ProfileSettings from './features/profile/ProfileSettings.jsx';
import ChatPage from './features/chat/ChatPage.jsx';
import ScheduledTasksPage from './features/tasks/ScheduledTasksPage.jsx';

import './styles/workspace-layout.css';

const navigation = [
  { name: 'Family Records', icon: House },
  { name: 'Invoice import', icon: Library },
  { name: 'Overview', icon: House },
  { name: 'Chat', icon: MessageSquare },
  { name: 'Channels & hashtags', icon: Hash },
  { name: 'Library', icon: Library },
  { name: 'Python workspace', icon: Code2 },
  { name: 'Scheduled tasks', icon: CalendarClock },
  { name: 'Chat history', icon: History },
  { name: 'Servers', icon: Server },
];

const features = [
  {
    name: 'Chat',
    title: 'Chat & connect',
    description: 'Conversations with your favorite AI models.',
    icon: MessageSquare,
  },
  {
    name: 'Python workspace',
    title: 'Build with Python',
    description: 'Run code and explore your ideas.',
    icon: Code2,
  },
  {
    name: 'Library',
    title: 'Keep it organized',
    description: 'A personal home for your files and ideas.',
    icon: Library,
  },
  {
    name: 'Scheduled tasks',
    title: 'Set it in motion',
    description: 'Schedule work and automate your routine.',
    icon: CalendarClock,
  },
];

function AuthForm({ onAuthenticated }) {
  const [mode, setMode] = useState('login');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');

    if (!window.orbit) {
      setError('Open the Electron app to use local accounts.');
      return;
    }

    const input = Object.fromEntries(new FormData(event.currentTarget));

    setBusy(true);

    try {
      const result = await window.orbit[mode](input);

      if (result.error) {
        setError(result.error);
      } else {
        onAuthenticated(result.data);
      }
    } catch {
      setError('Unable to open your account. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  function toggleMode() {
    setMode(mode === 'login' ? 'signup' : 'login');
    setError('');
  }

  return (
    <section className="auth-card">
      <div className="auth-top">
        <ShieldCheck size={25} />
        <span>LOCAL ACCOUNT</span>
      </div>

      <h2>{mode === 'login' ? 'Make yourself at home.' : 'Your orbit starts here.'}</h2>

      <p>
        {mode === 'login'
          ? 'Sign in to your personal workspace.'
          : 'Create an account on this device.'}
      </p>

      <form onSubmit={handleSubmit}>
        {mode === 'signup' && (
          <label>
            Your name
            <input
              name="name"
              placeholder="Alex Morgan"
              autoComplete="name"
              maxLength={80}
              required
              disabled={busy}
            />
          </label>
        )}

        <label>
          Email address
          <input
            name="email"
            type="email"
            placeholder="you@example.com"
            autoComplete="email"
            maxLength={254}
            required
            disabled={busy}
          />
        </label>

        <label>
          Password
          <input
            name="password"
            type="password"
            placeholder={mode === 'signup' ? 'At least 8 characters' : 'Enter your password'}
            autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
            minLength={mode === 'signup' ? 8 : 1}
            maxLength={1024}
            required
            disabled={busy}
          />
        </label>

        {error && (
          <div className="error" role="alert">
            {error}
          </div>
        )}

        <button className="primary" disabled={busy}>
          {busy ? 'Please wait…' : mode === 'login' ? 'Sign in to workspace' : 'Create account'}

          <ArrowRight size={17} />
        </button>
      </form>

      <div className="auth-switch">
        {mode === 'login' ? 'New to Orbit?' : 'Already have an account?'}

        <button type="button" onClick={toggleMode} disabled={busy}>
          {mode === 'login' ? 'Create an account' : 'Sign in'}
        </button>
      </div>

      <div className="auth-note">Your account stays on this device.</div>
    </section>
  );
}

function App() {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [active, setActive] = useState('Overview');
  const [error, setError] = useState('');
  const [loggingOut, setLoggingOut] = useState(false);

  useEffect(() => {
    async function restoreSession() {
      try {
        if (!window.orbit) {
          throw new Error('Open the Electron desktop window to use this app.');
        }

        const result = await window.orbit.current();

        if (result.error) {
          throw new Error(result.error);
        }

        setUser(result.data);
      } catch (error) {
        setError(error.message || 'Could not restore your session.');
      } finally {
        setLoading(false);
      }
    }

    restoreSession();
  }, []);

  async function logout() {
    setLoggingOut(true);
    setError('');

    try {
      const result = await window.orbit.logout();

      if (result.error) {
        throw new Error(result.error);
      }

      setUser(null);
      setActive('Overview');
    } catch (error) {
      setError(error.message || 'Unable to log out.');
    } finally {
      setLoggingOut(false);
    }
  }

  if (loading) {
    return (
      <div className="loading">
        <Orbit size={32} />
        Opening your workspace…
      </div>
    );
  }

  if (!user) {
    return (
      <div className="login-page">
        <div className="login-brand">
          <Orbit size={32} />
          <strong>orbit</strong>
          <span>DESKTOP</span>
        </div>

        <main className="login-layout">
          <section className="login-welcome">
            <div className="pill">
              <Sparkles size={14} />
              YOUR PERSONAL WORKSPACE
            </div>

            <h1>
              Your ideas.
              <br />
              Your space.
              <br />
              Your orbit.
            </h1>

            <p>A private home for your conversations, code, and everything you’re working on.</p>

            <div className="login-privacy">
              <ShieldCheck size={20} />

              <div>
                <strong>Local-first. Yours by design.</strong>
                <span>Your account stays on this device.</span>
              </div>
            </div>
          </section>

          <div className="login-form-container">
            {error && (
              <div className="error" role="alert">
                {error}
              </div>
            )}

            <AuthForm
              onAuthenticated={(account) => {
                setUser(account);
                setActive('Overview');
                setError('');
              }}
            />
          </div>
        </main>

        <div className="login-footer">A calmer place to do your best work.</div>
      </div>
    );
  }

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">
          <Orbit size={30} />
          <strong>orbit</strong>
          <span>DESKTOP</span>
        </div>

        <div className="workspace">
          <div className="workspace-icon">O</div>
          <div>
            Personal workspace
            <small>Local workspace</small>
          </div>
        </div>

        <div className="nav-label">WORKSPACE</div>

        <nav>
          {navigation.map(({ name, icon: Icon }) => (
            <button
              key={name}
              className={active === name ? 'nav-item active' : 'nav-item'}
              onClick={() => setActive(name)}
            >
              <Icon size={18} />
              <span>{name}</span>
            </button>
          ))}
        </nav>

        <div className="sidebar-bottom">
          <div className="local-status">
            <span className="status-dot" />
            Local-first. Yours by design.
          </div>

          <div className="profile">
            <button
              type="button"
              className="profile-open"
              title="Profile settings"
              aria-label="Profile settings"
              aria-current={active === 'Profile settings' ? 'page' : undefined}
              onClick={() => setActive('Profile settings')}
            >
              <span className="avatar">{user ? user.name.slice(0, 2).toUpperCase() : 'O'}</span>

              <span className="profile-text">
                <strong>{user ? user.name : 'Your workspace'}</strong>
                <small>{user ? user.email : 'Sign in to get started'}</small>
              </span>

              <Settings size={14} />
            </button>
            {user && (
              <button
                className="logout"
                title="Log out"
                aria-label="Log out"
                onClick={logout}
                disabled={loggingOut}
              >
                <LogOut size={18} />
              </button>
            )}
          </div>
        </div>
      </aside>

      <main>
        <header>
          <div>
            Workspace <span>/</span> {active}
          </div>

          <div className="device-status">
            <span className="status-dot" />
            On this device
          </div>
        </header>

        <div className="content">
          {error && (
            <div className="error global-error" role="alert">
              {error}
            </div>
          )}

          {['Chat', 'Chat history'].includes(active) ? (
            <ChatPage key={user?.id || 'signed-out'} user={user} />
          ) : ['Profile settings', 'APIs & AI models'].includes(active) ? (
            <ProfileSettings key={user?.id || 'signed-out'} user={user} />
          ) : active === 'Family Records' ? (
  <FamilyWorkspace key={user?.id || 'signed-out'} />
) : active === 'Invoice import' ? (
  <InvoiceImportPage key={user?.id || 'signed-out'} />
) : active === 'Scheduled tasks' ? (
            <ScheduledTasksPage key={user?.id || 'signed-out'} user={user} />
          ) : active === 'Servers' ? (
            <ServersPage />
          ) : active === 'Library' ? (
            <LibraryPage />
          ) : active === 'Python workspace' ? (
            <PythonWorkspace />
          ) : active === 'Overview' ? (
            <>
              <div className="main-grid">
                <section className="hero">
                  <div className="pill">
                    <Sparkles size={14} />
                    MADE FOR YOUR FLOW
                  </div>

                  <h2>
                    One workspace.
                    <br />
                    Endless possibilities.
                  </h2>

                  <p>
                    Your conversations, code, and ideas.
                    <br />
                    Connected in a space you can call your own.
                  </p>

                  <div className="hero-art">
                    <Orbit size={135} strokeWidth={0.8} />
                  </div>

                  <div className="hero-footer">
                    <ShieldCheck size={16} />
                    Private by default. Local by design.
                  </div>
                </section>

                {user ? (
                  <section className="auth-card signed-in">
                    <ShieldCheck size={38} />
                    <div className="eyebrow">YOU’RE ALL SET</div>
                    <h2>Your space is ready.</h2>
                    <p>
                      Signed in as <strong>{user.email}</strong>.
                    </p>
                    <p>
                      Your session is saved. You can close Orbit and return to your account later.
                    </p>
                    <button className="secondary" onClick={logout} disabled={loggingOut}>
                      {loggingOut ? 'Logging out…' : 'Log out'}
                      <LogOut size={16} />
                    </button>
                  </section>
                ) : (
                  <AuthForm
                    onAuthenticated={(account) => {
                      setUser(account);
                      setError('');
                    }}
                  />
                )}
              </div>

              <section className="features">
                <h2>A home for everything you do</h2>
                <p>Your workspace is taking shape. Here’s what’s next.</p>

                <div className="feature-grid">
                  {features.map((feature) => {
                    const Icon = feature.icon;

                    return (
                      <button
                        key={feature.name}
                        className="feature-card"
                        onClick={() => setActive(feature.name)}
                      >
                        <div className="feature-top">
                          <Icon size={23} />
                          <span>Coming soon</span>
                        </div>

                        <h3>{feature.title}</h3>
                        <p>{feature.description}</p>
                      </button>
                    );
                  })}
                </div>
              </section>
            </>
          ) : (
            <section className="placeholder">
              <div className="pill">COMING SOON</div>
              <h2>{active}</h2>
              <p>This feature is planned for an upcoming milestone.</p>
              <button className="primary" onClick={() => setActive('Overview')}>
                Back to overview
                <ArrowRight size={17} />
              </button>
            </section>
          )}
        </div>

        <footer>
          A calmer place to do your best work.
          <span>Orbit v0.1.0</span>
        </footer>
      </main>
    </div>
  );
}

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
