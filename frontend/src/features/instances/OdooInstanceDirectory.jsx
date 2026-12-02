import React, { useMemo, useState } from 'react';
import { Layers, ArrowUpRight } from 'lucide-react';

import { DataTable } from '@/components/common/data-table';
import { TableToolbar } from '@/components/common/table-toolbar';
import { SplitView } from '@/components/common/split-view';
import { DetailPanel } from '@/components/common/detail-panel';
import { DetailSection, DetailField } from '@/components/common/detail-section';
import { StatusIndicator } from '@/components/common/status-indicator';
import { Button } from '@/components/ui/button';

function InstanceStatus({ status }) {
  const value = String(status || 'Unknown');

  const tone = ['active', 'running'].includes(value.toLowerCase())
    ? 'success'
    : ['failed', 'inactive', 'stopped'].includes(value.toLowerCase())
      ? 'danger'
      : 'neutral';

  return <StatusIndicator label={value} tone={tone} />;
}

export default function OdooInstanceDirectory({ instances, busy, onOpen }) {
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState(null);

  const selected = instances.find((row) => row.id === selectedId);

  const columns = useMemo(
    () => [
      {
        id: 'instance',
        header: 'Instance',
        accessorFn: (row) => row.domain || row.service,

        cell: ({ row }) => (
          <div className="flex items-center gap-2">
            <div className="flex size-8 shrink-0 items-center justify-center rounded-md border border-border bg-muted">
              <Layers size={16} />
            </div>

            <div className="min-w-0">
              <div className="font-medium">{row.original.domain || row.original.service}</div>

              <div className="text-[11px] text-muted-foreground">{row.original.service}</div>
            </div>
          </div>
        ),
      },
      {
        id: 'version',
        header: 'Version',
        accessorFn: (row) => row.details?.version || 'Unknown',
      },
      {
        id: 'status',
        header: 'Last recorded status',
        accessorFn: (row) => row.details?.status || 'Unknown',

        cell: ({ getValue }) => <InstanceStatus status={getValue()} />,
      },
      {
        id: 'workers',
        header: 'Workers',
        accessorFn: (row) => row.details?.workers ?? 'Unknown',
      },
      {
        accessorKey: 'updatedAt',
        header: 'Last checked',
        cell: ({ getValue }) => (getValue() ? new Date(getValue()).toLocaleString() : '—'),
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
            title={selected.domain || selected.service}
            description="Odoo instance"
            onClose={() => setSelectedId(null)}
            footer={
              <Button
                type="button"
                variant="outline"
                className="w-full"
                disabled={busy}
                onClick={() => onOpen(selected.id)}
              >
                <ArrowUpRight size={14} />
                Open instance workspace
              </Button>
            }
          >
            <DetailSection title="Instance information">
              <DetailField label="Domain">{selected.domain || 'Not configured'}</DetailField>

              <DetailField label="Service">{selected.service}</DetailField>

              <DetailField label="Version">{selected.details?.version || 'Unknown'}</DetailField>

              <DetailField label="Edition">{selected.details?.edition || 'Unknown'}</DetailField>

              <DetailField label="Status">
                <InstanceStatus status={selected.details?.status} />
              </DetailField>

              <DetailField label="Workers">{selected.details?.workers ?? 'Unknown'}</DetailField>
            </DetailSection>

            <DetailSection title="Service configuration">
              <DetailField label="Service user">
                {selected.details?.runUser || 'Unknown'}
              </DetailField>

              <DetailField label="HTTP port">{selected.details?.port || 'Unknown'}</DetailField>

              <DetailField label="Config file">
                {selected.details?.configPath || 'Not detected'}
              </DetailField>

              <DetailField label="Last checked">
                {selected.updatedAt ? new Date(selected.updatedAt).toLocaleString() : '—'}
              </DetailField>
            </DetailSection>
          </DetailPanel>
        ) : undefined
      }
    >
      <TableToolbar
        search={search}
        onSearchChange={setSearch}
        placeholder="Search Odoo instances..."
      />

      <DataTable
        columns={columns}
        data={instances}
        search={search}
        selectedId={selectedId}
        getRowId={(row) => row.id}
        onRowClick={busy ? undefined : (row) => setSelectedId(row.id)}
        pageSize={20}
        emptyMessage="No Odoo instances registered."
      />
    </SplitView>
  );
}
