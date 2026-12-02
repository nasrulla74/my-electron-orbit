import { Orbit, PanelLeftClose, PanelLeftOpen, Settings, LogOut } from 'lucide-react';

import { navigationGroups } from '@/config/navigation';
import { cn } from '@/lib/utils';

interface SidebarProps {
  active: string;
  onNavigate: (page: string) => void;
  collapsed: boolean;
  onToggle: () => void;
  onLogout: () => void;
  loggingOut?: boolean;
  user: {
    name: string;
    email: string;
  };
}

export function AppSidebar({
  active,
  onNavigate,
  collapsed,
  onToggle,
  onLogout,
  loggingOut,
  user,
}: SidebarProps) {
  return (
    <aside className={cn('orbit-sidebar', collapsed && 'is-collapsed')}>
      <div className="orbit-sidebar-brand">
        {!collapsed && (
          <div className="orbit-brand-name">
            <Orbit size={18} />
            <span>Orbit Desktop</span>
          </div>
        )}

        <button
          type="button"
          className="orbit-icon-button"
          onClick={onToggle}
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-expanded={!collapsed}
        >
          {collapsed ? <PanelLeftOpen size={15} /> : <PanelLeftClose size={15} />}
        </button>
      </div>

      <nav className="orbit-navigation">
        {navigationGroups.map((group) => (
          <div className="orbit-nav-group" key={group.label}>
            {!collapsed && <div className="orbit-nav-label">{group.label}</div>}

            {group.items.map(({ name, icon: Icon }) => (
              <button
                type="button"
                key={name}
                title={name}
                aria-label={name}
                aria-current={active === name ? 'page' : undefined}
                className={cn('orbit-nav-item', active === name && 'is-active')}
                onClick={() => onNavigate(name)}
              >
                <Icon size={16} />
                {!collapsed && <span>{name}</span>}
              </button>
            ))}
          </div>
        ))}
      </nav>

      <div className="orbit-sidebar-footer">
        <button
          type="button"
          className={cn('orbit-nav-item', active === 'Profile settings' && 'is-active')}
          title="Settings"
          aria-label="Settings"
          onClick={() => onNavigate('Profile settings')}
        >
          <Settings size={16} />
          {!collapsed && <span>Settings</span>}
        </button>

        <div className="orbit-account">
          <div className="orbit-account-avatar">{user.name.slice(0, 2).toUpperCase()}</div>

          {!collapsed && (
            <div className="orbit-account-info">
              <strong>{user.name}</strong>
              <small>{user.email}</small>
            </div>
          )}
        </div>

        <button
          type="button"
          className="orbit-nav-item"
          title="Log out"
          aria-label="Log out"
          onClick={onLogout}
          disabled={loggingOut}
        >
          <LogOut size={16} />
          {!collapsed && <span>Log out</span>}
        </button>
      </div>
    </aside>
  );
}
