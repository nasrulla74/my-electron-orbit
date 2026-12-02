import React, { useMemo, useState } from 'react';

import { DataTable } from '@/components/common/data-table';
import { TableToolbar } from '@/components/common/table-toolbar';
import { StatusIndicator } from '@/components/common/status-indicator';

export default function WorkflowDirectory({ workflows, selectedId, onSelect, busy }) {
  const [search, setSearch] = useState('');
  const [showArchived, setShowArchived] = useState(false);

  const records = useMemo(
    () => workflows.filter((row) => showArchived || !row.archived),
    [workflows, showArchived],
  );

  const columns = useMemo(
    () => [
      {
        accessorKey: 'name',
        header: 'Workflow',
        cell: ({ row }) => (
          <div>
            <div className="font-medium">{row.original.name}</div>

            <div className="mt-0.5 text-[11px] text-muted-foreground">
              {row.original.document_type === 'in_invoice' ? 'Vendor bill' : 'Customer invoice'}
            </div>
          </div>
        ),
      },
      {
        accessorKey: 'connection_name',
        header: 'Connection',
      },
      {
        accessorKey: 'journal_name',
        header: 'Journal',
      },
      {
        accessorKey: 'ai_model',
        header: 'AI model',
      },
      {
        accessorKey: 'import_count',
        header: 'Imports',
      },
      {
        id: 'status',
        header: 'Status',
        accessorFn: (row) => (row.archived ? 'Archived' : 'Active'),
        cell: ({ row }) => (
          <StatusIndicator
            label={row.original.archived ? 'Archived' : 'Active'}
            tone={row.original.archived ? 'neutral' : 'success'}
          />
        ),
      },
    ],
    [],
  );

  return (
    <div className="workflow-directory min-w-0">
      <TableToolbar
        search={search}
        onSearchChange={setSearch}
        placeholder="Search workflows..."
        filters={
          <label className="workflow-checkbox">
            <input
              type="checkbox"
              checked={showArchived}
              onChange={(event) => setShowArchived(event.target.checked)}
            />
            Include archived
          </label>
        }
      />

      <DataTable
        columns={columns}
        data={records}
        search={search}
        selectedId={selectedId}
        getRowId={(row) => row.id}
        onRowClick={busy ? undefined : onSelect}
        pageSize={20}
        emptyMessage="No workflows configured yet."
      />
    </div>
  );
}
