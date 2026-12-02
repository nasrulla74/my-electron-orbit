import type { ReactNode } from 'react';
import { Inbox, type LucideIcon } from 'lucide-react';

interface EmptyStateProps {
  title?: string;
  description?: string;
  icon?: LucideIcon;
  action?: ReactNode;
}

export function EmptyState({
  title = 'No records found',
  description,
  icon: Icon = Inbox,
  action,
}: EmptyStateProps) {
  return (
    <div className="flex min-h-40 flex-col items-center justify-center gap-2 p-4 text-center">
      <Icon size={24} strokeWidth={1.5} className="text-muted-foreground" />

      <h3 className="text-sm font-medium text-foreground">{title}</h3>

      {description && <p className="max-w-sm text-xs text-muted-foreground">{description}</p>}

      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}
