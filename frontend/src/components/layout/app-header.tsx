import { Layers, ChevronRight, Settings } from 'lucide-react';

import { ThemeSwitcher } from '@/components/theme-switcher';

interface AppHeaderProps {
  active: string;
  onNavigate: (page: string) => void;
  user: {
    name: string;
  };
}

export function AppHeader({ active, onNavigate, user }: AppHeaderProps) {
  return (
    <header className="orbit-header">
      <div className="orbit-breadcrumb">
        <Layers size={15} />

        <button
          type="button"
          onClick={() => onNavigate('Overview')}
          className="orbit-breadcrumb-link"
        >
          Workspace
        </button>

        <ChevronRight size={12} />

        <span className="orbit-breadcrumb-current">{active}</span>
      </div>

      <div className="orbit-header-actions">
        <span className="orbit-local-status">
          <span className="orbit-status-dot" />
          Local
        </span>

        <ThemeSwitcher />

        <span className="orbit-header-divider" />

        <button
          type="button"
          className="orbit-icon-button"
          title="Settings"
          aria-label="Settings"
          onClick={() => onNavigate('Profile settings')}
        >
          <Settings size={15} />
        </button>

        <button
          type="button"
          className="orbit-account-avatar"
          title={user.name}
          aria-label="Account settings"
          onClick={() => onNavigate('Profile settings')}
        >
          {user.name.slice(0, 1).toUpperCase()}
        </button>
      </div>
    </header>
  );
}
