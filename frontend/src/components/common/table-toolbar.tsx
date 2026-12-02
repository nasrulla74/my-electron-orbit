import type { ReactNode } from 'react';
import { Search, X } from 'lucide-react';

import { Input } from '@/components/ui/input';
import { IconButton } from './icon-button';

interface TableToolbarProps {
  search: string;
  onSearchChange: (value: string) => void;
  placeholder?: string;
  filters?: ReactNode;
  actions?: ReactNode;
}

export function TableToolbar({
  search,
  onSearchChange,
  placeholder = 'Search records...',
  filters,
  actions,
}: TableToolbarProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-card px-3 py-2">
      <div className="flex flex-wrap items-center gap-2">
        <div className="orbit-table-search relative flex items-center">
          <Search className="pointer-events-none absolute left-2 size-3.5 text-muted-foreground" />

          <Input
            value={search}
            onChange={(event) => onSearchChange(event.target.value)}
            placeholder={placeholder}
            aria-label={placeholder}
            className="h-7 w-56 pl-7 pr-8 text-xs"
          />

          {search && (
            <div className="absolute right-0">
              <IconButton icon={X} label="Clear search" onClick={() => onSearchChange('')} />
            </div>
          )}
        </div>

        {filters}
      </div>

      {actions && <div className="flex items-center gap-1">{actions}</div>}
    </div>
  );
}
