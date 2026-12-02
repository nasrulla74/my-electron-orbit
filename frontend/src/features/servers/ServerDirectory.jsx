import React, { useMemo, useState } from 'react';
import { Server } from 'lucide-react';

import { DataTable } from '@/components/common/data-table';
import { TableToolbar } from '@/components/common/table-toolbar';

export default function ServerDirectory({ servers, selectedId, onSelect, busy }) {
  const [search, setSearch] = useState('');

  const columns = useMemo(
    () => [
      {
        accessorKey: 'name',
        header: 'Server',
        cell: ({ row }) => (
          <div className="flex items-center gap-2">
            <div className="flex size-8 shrink-0 items-center justify-center rounded-md border border-border bg-muted">
              <Server size={16} className="text-muted-foreground" />
            </div>

            <span className="font-medium">{row.original.name}</span>
          </div>
        ),
      },
      {
        accessorKey: 'host',
        header: 'Host',
      },
      {
        accessorKey: 'username',
        header: 'Username',
      },
      {
        accessorKey: 'port',
        header: 'Port',
      },
      {
        id: 'authentication',
        header: 'Authentication',
        accessorFn: (row) => (row.authType === 'key' ? 'SSH key' : 'Password'),
      },
    ],
    [],
  );

  return (
    <div className="min-w-0 bg-card">
      <TableToolbar search={search} onSearchChange={setSearch} placeholder="Search servers..." />

      <DataTable
        columns={columns}
        data={servers}
        search={search}
        selectedId={selectedId}
        getRowId={(row) => row.id}
        onRowClick={busy ? undefined : onSelect}
        pageSize={20}
        emptyMessage="No servers configured yet."
      />
    </div>
  );
}
