import type { ReactNode } from 'react';
import { X } from 'lucide-react';

import { IconButton } from './icon-button';
import { cn } from '@/lib/utils';

interface DetailPanelProps {
  title: string;
  description?: string;
  children: ReactNode;
  actions?: ReactNode;
  footer?: ReactNode;
  onClose: () => void;
  className?: string;
}

export function DetailPanel({
  title,
  description,
  children,
  actions,
  footer,
  onClose,
  className,
}: DetailPanelProps) {
  return (
    <aside
      aria-label={title}
      className={cn(
        'flex h-full min-h-0 min-w-0 flex-col',
        'border-l border-border bg-card',
        className,
      )}
    >
      <div className="flex min-h-12 shrink-0 items-center justify-between gap-2 border-b border-border px-3 py-2">
        <div className="min-w-0">
          <h2 className="truncate text-sm font-semibold text-foreground">{title}</h2>

          {description && <p className="truncate text-xs text-muted-foreground">{description}</p>}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {actions}

          <IconButton icon={X} label="Close details" onClick={onClose} />
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-3">{children}</div>

      {footer && <div className="shrink-0 border-t border-border p-3">{footer}</div>}
    </aside>
  );
}
