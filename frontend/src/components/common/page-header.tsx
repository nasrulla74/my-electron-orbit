import type { ReactNode } from 'react';

interface PageHeaderProps {
  title: string;
  description?: string;
  actions?: ReactNode;
}

export function PageHeader({ title, description, actions }: PageHeaderProps) {
  return (
    <div className="flex min-h-12 items-center justify-between gap-4 py-1">
      <div className="min-w-0">
        <h1 className="orbit-page-title truncate">{title}</h1>

        {description && <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>}
      </div>

      {actions && <div className="flex shrink-0 items-center gap-1.5">{actions}</div>}
    </div>
  );
}
