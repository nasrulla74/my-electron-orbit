import React, { useState } from 'react';
import { Database, Plug, UserRound } from 'lucide-react';
import AIModelsPage from '../ai/AIModelsPage.jsx';
import OdooConnectionsSettings from './OdooConnectionsSettings.jsx';

export default function ProfileSettings({ user }) {
  const [section, setSection] = useState('ai');

  return (
    <section className="profile-settings">
      <aside className="profile-settings-nav">
        <h2>Profile settings</h2>

        <nav aria-label="Profile settings sections">
          <button
            type="button"
            aria-pressed={section === 'account'}
            onClick={() => setSection('account')}
          >
            <UserRound size={15} />
            Account
          </button>

          <button type="button" aria-pressed={section === 'ai'} onClick={() => setSection('ai')}>
            <Plug size={15} />
            APIs & AI models
          </button>

          <button
            type="button"
            aria-pressed={section === 'odoo'}
            onClick={() => setSection('odoo')}
          >
            <Database size={15} />
            Odoo connections
          </button>
        </nav>
      </aside>

      <div className="profile-settings-body">
        {section === 'ai' ? (
          <AIModelsPage key={user?.id || 'signed-out'} user={user} />
        ) : section === 'odoo' ? (
          <OdooConnectionsSettings />
        ) : (
          <section className="profile-account">
            <h2>Account</h2>

            <dl>
              <dt>Name</dt>
              <dd>{user.name}</dd>

              <dt>Email</dt>
              <dd>{user.email}</dd>

              <dt>Workspace</dt>
              <dd>Personal workspace · On this device</dd>
            </dl>
          </section>
        )}
      </div>
    </section>
  );
}
