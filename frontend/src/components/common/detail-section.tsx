import type { ReactNode } from 'react';

interface DetailSectionProps {
  title: string;
  children: ReactNode;
  actions?: ReactNode;
}

export function DetailSection({ title, children, actions }: DetailSectionProps) {
  return (
    <section className="mb-4">
      <div className="mb-2 flex items-center justify-between">
        <h3 className="text-xs font-semibold text-foreground">{title}</h3>

        {actions}
      </div>

      <div className="space-y-2">{children}</div>
    </section>
  );
}

interface DetailFieldProps {
  label: string;
  children?: ReactNode;
}

export function DetailField({ label, children }: DetailFieldProps) {
  return (
    <div className="grid grid-cols-[110px_minmax(0,1fr)] items-start gap-2 text-xs">
      <span className="text-muted-foreground">{label}</span>

      <span className="wrap-break-words text-foreground">{children ?? '—'}</span>
    </div>
  );
}
