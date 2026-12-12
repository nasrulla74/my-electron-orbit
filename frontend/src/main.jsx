import WorkflowsPage from './features/workflows/WorkflowsPage.jsx';
import FamilyWorkspace from './features/family/FamilyWorkspace.jsx';
import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import BusinessWorkspace from './features/business/BusinessWorkspace.jsx';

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

import { AppHeader } from '@/components/layout/app-header';

import LibraryPage from './features/library/library.jsx';
import PythonWorkspace from './features/python/PythonWorkspace.jsx';
import ServersPage from './features/servers/ServersPage.jsx';
import ProfileSettings from './features/profile/ProfileSettings.jsx';
import ChatPage from './features/chat/ChatPage.jsx';
import ScheduledTasksPage from './features/tasks/ScheduledTasksPage.jsx';
import AgentsPage from './features/agents/AgentsPage.jsx';
import AccountingPage from './features/accounting/AccountingPage.jsx';

import { ThemeProvider } from '@/providers/theme-provider';
import { TooltipProvider } from '@/components/ui/tooltip';
import { AppSidebar } from '@/components/layout/app-sidebar';
import OverviewPage from './features/overview/OverviewPage';
import UiPreviewPage from './features/ui-preview/UiPreviewPage';

import './styles/tailwind.css';
import './styles/styles.css';
import './styles/app-shell.css';
import './styles/workspace-layout.css';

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

  const [sidebarCollapsed, setSidebarCollapsed] = useState(
    () => localStorage.getItem('orbit-sidebar-collapsed') === 'true',
  );

  useEffect(() => {
    localStorage.setItem('orbit-sidebar-collapsed', String(sidebarCollapsed));
  }, [sidebarCollapsed]);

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
    <div className={`orbit-shell ${sidebarCollapsed ? 'is-collapsed' : ''}`}>
      <AppSidebar
        active={active}
        onNavigate={setActive}
        collapsed={sidebarCollapsed}
        onToggle={() => setSidebarCollapsed((value) => !value)}
        onLogout={logout}
        loggingOut={loggingOut}
        user={user}
      />

      <main>
        <AppHeader active={active} onNavigate={setActive} user={user} />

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
          ) : active === 'Agents' ? (
            <AgentsPage key={user?.id || 'signed-out'} />
          ) : active === 'Accounting' ? (
            <AccountingPage key={user?.id || 'signed-out'} />
          ) : active === 'Appeul Business' ? (
            <BusinessWorkspace key={user?.id || 'signed-out'} />
          ) : active === 'Workflows' ? (
            <WorkflowsPage key={user?.id || 'signed-out'} />
          ) : active === 'Scheduled tasks' ? (
            <ScheduledTasksPage key={user?.id || 'signed-out'} user={user} />
          ) : active === 'Servers' ? (
            <ServersPage />
          ) : active === 'Library' ? (
            <LibraryPage />
          ) : active === 'Python workspace' ? (
            <PythonWorkspace />
          ) : active === 'UI Preview' ? (
            <UiPreviewPage />
          ) : active === 'Overview' ? (
            <OverviewPage user={user} onNavigate={setActive} />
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
      </main>
    </div>
  );
}

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ThemeProvider>
      <TooltipProvider>
        <App />
      </TooltipProvider>
    </ThemeProvider>
  </React.StrictMode>,
);
