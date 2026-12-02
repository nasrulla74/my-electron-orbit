import { useMemo, useState } from 'react';
import { Plus, Pencil, RefreshCw, Trash2 } from 'lucide-react';
import type { ColumnDef } from '@tanstack/react-table';

import { PageHeader } from '@/components/common/page-header';
import { IconButton } from '@/components/common/icon-button';
import { TableToolbar } from '@/components/common/table-toolbar';
import { DataTable } from '@/components/common/data-table';
import { SplitView } from '@/components/common/split-view';
import { DetailPanel } from '@/components/common/detail-panel';
import { DetailSection, DetailField } from '@/components/common/detail-section';
import { StatusIndicator, type StatusTone } from '@/components/common/status-indicator';

type RecordItem = {
  id: string;
  name: string;
  category: string;
  status: string;
  tone: StatusTone;
};

const records: RecordItem[] = [
  {
    id: '001',
    name: 'Sample family record',
    category: 'Personal',
    status: 'Active',
    tone: 'success',
  },
  {
    id: '002',
    name: 'Sample invoice',
    category: 'Business',
    status: 'Pending',
    tone: 'warning',
  },
  {
    id: '003',
    name: 'Sample server',
    category: 'Infrastructure',
    status: 'Connected',
    tone: 'success',
  },
  {
    id: '004',
    name: 'Sample document',
    category: 'Personal',
    status: 'Expired',
    tone: 'danger',
  },
  {
    id: '005',
    name: 'Sample task',
    category: 'Automation',
    status: 'Running',
    tone: 'info',
  },
  {
    id: '006',
    name: 'Sample archive',
    category: 'Library',
    status: 'Inactive',
    tone: 'neutral',
  },
];

export default function UiPreviewPage() {
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<RecordItem | null>(null);
  const [message, setMessage] = useState('');

  const columns = useMemo<ColumnDef<RecordItem>[]>(
    () => [
      {
        accessorKey: 'name',
        header: 'Name',
      },
      {
        accessorKey: 'category',
        header: 'Category',
      },
      {
        accessorKey: 'status',
        header: 'Status',
        cell: ({ row }) => <StatusIndicator label={row.original.status} tone={row.original.tone} />,
      },
    ],
    [],
  );

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <PageHeader
        title="UI Preview"
        description="Reusable workspace component testing"
        actions={
          <>
            <IconButton
              icon={RefreshCw}
              label="Refresh"
              onClick={() => {
                setSearch('');
                setSelected(null);
                setMessage('Preview refreshed.');
              }}
            />

            <IconButton
              icon={Plus}
              label="Add record"
              variant="outline"
              onClick={() => setMessage('Add action clicked.')}
            />
          </>
        }
      />

      {message && (
        <div role="status" className="text-xs text-muted-foreground">
          {message}
        </div>
      )}

      <SplitView
        details={
          selected ? (
            <DetailPanel
              title={selected.name}
              description={`Record #${selected.id}`}
              onClose={() => setSelected(null)}
              actions={
                <>
                  <IconButton
                    icon={Pencil}
                    label="Edit record"
                    onClick={() => setMessage('Edit action clicked.')}
                  />

                  <IconButton
                    icon={Trash2}
                    label="Delete record"
                    onClick={() => setMessage('Delete preview action clicked.')}
                  />
                </>
              }
            >
              <DetailSection title="General information">
                <DetailField label="Record ID">{selected.id}</DetailField>

                <DetailField label="Name">{selected.name}</DetailField>

                <DetailField label="Category">{selected.category}</DetailField>

                <DetailField label="Status">
                  <StatusIndicator label={selected.status} tone={selected.tone} />
                </DetailField>
              </DetailSection>
            </DetailPanel>
          ) : undefined
        }
      >
        <TableToolbar
          search={search}
          onSearchChange={(value) => {
            setSearch(value);
            setSelected(null);
          }}
        />

        <DataTable
          columns={columns}
          data={records}
          search={search}
          selectedId={selected?.id}
          getRowId={(row) => row.id}
          onRowClick={setSelected}
          pageSize={4}
        />
      </SplitView>
    </div>
  );
}
