import React, { useMemo, useState } from 'react';
import { Trash2 } from 'lucide-react';

import { DataTable } from '@/components/common/data-table';
import { TableToolbar } from '@/components/common/table-toolbar';
import { IconButton } from '@/components/common/icon-button';
import { StatusIndicator } from '@/components/common/status-indicator';

const statusMap = {
  scanned: { label: 'Scanned', tone: 'info' },
  draft: { label: 'Draft', tone: 'neutral' },
  working: { label: 'Processing', tone: 'info' },
  posted: { label: 'Posted', tone: 'success' },
  paid: { label: 'Paid', tone: 'success' },
  failed: { label: 'Failed', tone: 'danger' },
  uncertain: { label: 'Needs review', tone: 'warning' },
};

export default function WorkflowImportHistoryTable({
  history,
  selectedId,
  busy,
  onSelect,
  onDelete,
}) {
  const [search, setSearch] = useState('');
  const [journal, setJournal] = useState('');
  const [status, setStatus] = useState('');

  const journals = useMemo(
    () => [...new Set(history.map((row) => row.journal_name || 'Unassigned'))].sort(),
    [history],
  );

  const filtered = useMemo(
    () =>
      history.filter((row) => {
        const journalName = row.journal_name || 'Unassigned';

        return (!journal || journalName === journal) && (!status || row.state === status);
      }),
    [history, journal, status],
  );

  const columns = useMemo(
    () => [
      {
        accessorKey: 'filename',
        header: 'Document',
        cell: ({ getValue }) => <span className="font-medium">{getValue()}</span>,
      },
      {
        id: 'journal',
        accessorFn: (row) => row.journal_name || 'Unassigned',
        header: 'Journal',
      },
      {
        id: 'status',
        accessorFn: (row) => statusMap[row.state]?.label || row.state,
        header: 'Status',
        cell: ({ row }) => {
          const state = row.original.state;

          const value = statusMap[state] || {
            label: state,
            tone: 'neutral',
          };

          return <StatusIndicator label={value.label} tone={value.tone} />;
        },
      },
      {
        accessorKey: 'created_at',
        header: 'Imported',
        cell: ({ getValue }) => (
          <span className="whitespace-nowrap text-muted-foreground">
            {new Date(getValue()).toLocaleString()}
          </span>
        ),
      },
      {
        id: 'actions',
        header: '',
        enableSorting: false,
        cell: ({ row }) => (
          <div className="flex justify-end">
            <IconButton
              icon={Trash2}
              label="Delete local import"
              disabled={busy || row.original.state === 'working'}
              onClick={(event) => {
                event.stopPropagation();
                onDelete(row.original);
              }}
            />
          </div>
        ),
      },
    ],
    [busy, onDelete],
  );

  return (
    <div className="invoice-directory">
      <TableToolbar
        search={search}
        onSearchChange={setSearch}
        placeholder="Search invoice imports..."
        filters={
          <>
            <select
              className="invoice-filter"
              aria-label="Filter by journal"
              value={journal}
              onChange={(event) => setJournal(event.target.value)}
            >
              <option value="">All journals</option>

              {journals.map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>

            <select
              className="invoice-filter"
              aria-label="Filter by status"
              value={status}
              onChange={(event) => setStatus(event.target.value)}
            >
              <option value="">All statuses</option>

              {Object.entries(statusMap).map(([key, value]) => (
                <option key={key} value={key}>
                  {value.label}
                </option>
              ))}
            </select>
          </>
        }
      />

      <DataTable
        columns={columns}
        data={filtered}
        search={search}
        selectedId={selectedId}
        getRowId={(row) => row.id}
        onRowClick={busy ? undefined : onSelect}
        pageSize={20}
        emptyMessage="No invoice imports found."
      />
    </div>
  );
}
