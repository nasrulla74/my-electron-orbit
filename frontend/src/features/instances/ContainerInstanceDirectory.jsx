import React, { useMemo, useState } from 'react';
import { Boxes, ArrowUpRight, Trash2 } from 'lucide-react';

import { DataTable } from '@/components/common/data-table';
import { TableToolbar } from '@/components/common/table-toolbar';
import { SplitView } from '@/components/common/split-view';
import { DetailPanel } from '@/components/common/detail-panel';
import { IconButton } from '@/components/common/icon-button';
import { StatusIndicator } from '@/components/common/status-indicator';
import { Button } from '@/components/ui/button';
import { DetailSection, DetailField } from '@/components/common/detail-section';

function ContainerStatus({ status }) {
  const value = status || 'Unknown';

  const tone =
    value === 'ready'
      ? 'success'
      : ['failed', 'deletion-unknown'].includes(value)
        ? 'danger'
        : ['installing', 'creating', 'deleting'].includes(value)
          ? 'warning'
          : 'neutral';

  return <StatusIndicator label={value} tone={tone} />;
}

export default function ContainerInstanceDirectory({
  instances,
  showDeleted,
  onShowDeletedChange,
  busy,
  onOpen,
  onDelete,
}) {
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState(null);

  const records = useMemo(
    () => instances.filter((row) => showDeleted || row.status !== 'deleted'),
    [instances, showDeleted],
  );

  const selected = records.find((row) => row.id === selectedId);

  const columns = useMemo(
    () => [
      {
        accessorKey: 'name',
        header: 'Instance',
        cell: ({ row }) => (
          <div className="flex items-center gap-2">
            <div className="flex size-8 shrink-0 items-center justify-center rounded-md border border-border bg-muted">
              <Boxes size={16} />
            </div>

            <div className="min-w-0">
              <div className="font-medium">{row.original.name}</div>

              <div className="text-[11px] text-muted-foreground">
                {row.original.metadata?.applicationContainer}
              </div>
            </div>
          </div>
        ),
      },
      {
        accessorKey: 'version',
        header: 'Version',
      },
      {
        accessorKey: 'status',
        header: 'Installation status',
        cell: ({ getValue }) => <ContainerStatus status={getValue()} />,
      },
      {
        id: 'port',
        header: 'HTTP port',
        accessorFn: (row) =>
          row.status !== 'deleted' && row.metadata?.httpPort
            ? `127.0.0.1:${row.metadata.httpPort}`
            : '—',
      },
    ],
    [],
  );

  return (
    <SplitView
      className="h-[60vh] min-h-[360px]"
      details={
        selected ? (
          <DetailPanel
            title={selected.name}
            description="Container instance"
            onClose={() => setSelectedId(null)}
            actions={
              selected.status !== 'deleted' && (
                <IconButton
                  icon={Trash2}
                  label="Delete instance"
                  disabled={busy}
                  onClick={() => onDelete(selected)}
                />
              )
            }
            footer={
              <Button
                type="button"
                variant="outline"
                className="w-full"
                disabled={
                  busy ||
                  (!selected.metadata?.httpPort &&
                    !['deleted', 'deletion-unknown'].includes(selected.status))
                }
                onClick={() => onOpen(selected.id)}
              >
                <ArrowUpRight size={14} />
                Open instance workspace
              </Button>
            }
          >
            <DetailSection title="Instance information">
              <DetailField label="Name">{selected.name}</DetailField>

              <DetailField label="Version">{selected.version}</DetailField>

              <DetailField label="Status">
                <ContainerStatus status={selected.status} />
              </DetailField>

              <DetailField label="HTTP port">
                {selected.status !== 'deleted' ? selected.metadata?.httpPort || '—' : '—'}
              </DetailField>
            </DetailSection>

            <DetailSection title="Container information">
              <DetailField label="Application">
                {selected.metadata?.applicationContainer || '—'}
              </DetailField>

              <DetailField label="Instance ID">{selected.id}</DetailField>
            </DetailSection>

            {selected.message && (
              <DetailSection title="Last operation">
                <p className="break-words text-xs text-muted-foreground">{selected.message}</p>
              </DetailSection>
            )}
          </DetailPanel>
        ) : undefined
      }
    >
      <TableToolbar
        search={search}
        onSearchChange={setSearch}
        placeholder="Search container instances..."
        filters={
          <label className="container-directory-filter">
            <input
              type="checkbox"
              checked={showDeleted}
              onChange={(event) => onShowDeletedChange(event.target.checked)}
            />
            Show deleted
          </label>
        }
      />

      <DataTable
        columns={columns}
        data={records}
        search={search}
        selectedId={selectedId}
        getRowId={(row) => row.id}
        onRowClick={busy ? undefined : (row) => setSelectedId(row.id)}
        pageSize={20}
        emptyMessage="No container instances found."
      />
    </SplitView>
  );
}
