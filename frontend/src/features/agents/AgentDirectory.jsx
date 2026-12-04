import React, { useMemo, useState } from 'react';
import { Bot } from 'lucide-react';

import { DataTable } from '@/components/common/data-table';
import { TableToolbar } from '@/components/common/table-toolbar';
import { StatusIndicator } from '@/components/common/status-indicator';

export default function AgentDirectory({ agents, selectedId, onSelect, busy }) {
  const [search, setSearch] = useState('');

  const columns = useMemo(
    () => [
      {
        accessorKey: 'name',
        header: 'Agent',
        cell: ({ row }) => (
          <div className="flex items-center gap-2">
            <Bot size={16} className="text-muted-foreground" />

            <div className="min-w-0">
              <div className="font-medium">{row.original.name}</div>

              <div className="text-[11px] text-muted-foreground">{row.original.id}</div>
            </div>
          </div>
        ),
      },
      {
        accessorKey: 'jurisdiction',
        header: 'Jurisdiction',
      },
      {
        accessorKey: 'provider',
        header: 'Provider',
        cell: ({ getValue }) => getValue() || 'Not configured',
      },
      {
        accessorKey: 'model',
        header: 'AI model',
        cell: ({ getValue }) => getValue() || '—',
      },
      {
        accessorKey: 'version',
        header: 'Version',
      },
      {
        id: 'status',
        header: 'Status',
        accessorFn: (row) => (row.enabled ? 'Enabled' : 'Disabled'),

        cell: ({ row }) => (
          <StatusIndicator
            label={row.original.enabled ? 'Enabled' : 'Disabled'}
            tone={row.original.enabled ? 'success' : 'neutral'}
          />
        ),
      },
    ],
    [],
  );

  return (
    <div className="min-w-0">
      <TableToolbar search={search} onSearchChange={setSearch} placeholder="Search agents..." />

      <DataTable
        columns={columns}
        data={agents}
        search={search}
        selectedId={selectedId}
        getRowId={(row) => row.id}
        onRowClick={busy ? undefined : onSelect}
        pageSize={20}
        emptyMessage="No agents available."
      />
    </div>
  );
}
