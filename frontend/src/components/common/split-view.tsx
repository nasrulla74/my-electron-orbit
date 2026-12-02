import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

interface SplitViewProps {
  children: ReactNode;
  details?: ReactNode;
  className?: string;
}

export function SplitView({ children, details, className }: SplitViewProps) {
  return (
    <div
      className={cn(
        'grid min-h-0 min-w-0 flex-1 overflow-hidden',
        'rounded-md border border-border bg-card',
        details ? 'grid-cols-[minmax(0,1fr)_360px]' : 'grid-cols-1',
        className,
      )}
    >
      <div className="min-h-0 min-w-0 overflow-auto">{children}</div>

      {details}
    </div>
  );
}
