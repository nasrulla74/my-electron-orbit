import React, { useEffect, useState } from 'react';

import { RefreshCw, BookOpen, Search } from 'lucide-react';

import { DataTable } from '@/components/common/data-table';
import { TableToolbar } from '@/components/common/table-toolbar';
import { SplitView } from '@/components/common/split-view';
import { IconButton } from '@/components/common/icon-button';
import { StatusIndicator } from '@/components/common/status-indicator';
import { LoadingState } from '@/components/common/loading-state';
import KnowledgeSearch from './KnowledgeSearch.jsx';
import KnowledgeSourcePanel from './KnowledgeSourcePanel.jsx';

const columns = [
  {
    accessorKey: 'name',
    header: 'Knowledge Source',
    cell: ({ row }) => (
      <div className="flex items-center gap-2">
        <BookOpen size={15} className="shrink-0 text-muted-foreground" />

        <span className="font-medium">{row.original.name}</span>
      </div>
    ),
  },
  {
    accessorKey: 'source_type',
    header: 'Category',
  },
  {
    accessorKey: 'document_count',
    header: 'Documents',
  },
  {
    accessorKey: 'version_count',
    header: 'Versions',
  },
  {
    accessorKey: 'verified_count',
    header: 'Verified',
  },
  {
    accessorKey: 'pending_count',
    header: 'Pending',
  },
  {
    id: 'status',
    header: 'Status',

    accessorFn: (row) =>
      row.pending_count > 0
        ? 'Review required'
        : row.verified_count > 0
          ? 'Verified'
          : row.version_count > 0
            ? 'Needs attention'
            : 'Not downloaded',

    cell: ({ getValue }) => {
      const status = getValue();

      return (
        <StatusIndicator
          label={status}
          tone={
            status === 'Verified'
              ? 'success'
              : status === 'Review required' || status === 'Needs attention'
                ? 'warning'
                : 'neutral'
          }
        />
      );
    },
  },
];

export default function KnowledgePage() {
  const [sources, setSources] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tab, setTab] = useState('sources');
  const selected = sources.find((source) => source.id === selectedId);

  async function reload() {
    setLoading(true);
    setError('');

    try {
      const result = await window.orbit.agents.listKnowledgeSources();

      if (result.error) {
        throw new Error(result.error);
      }

      setSources(result.data || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void reload();
  }, []);

  const totalDocuments = sources.reduce((sum, source) => sum + source.document_count, 0);

  const totalVersions = sources.reduce((sum, source) => sum + source.version_count, 0);

  const pending = sources.reduce((sum, source) => sum + source.pending_count, 0);

  const verified = sources.reduce((sum, source) => sum + source.verified_count, 0);

  const metrics = [
    { label: 'Official sources', value: sources.length },
    { label: 'Documents', value: totalDocuments },
    { label: 'Versions', value: totalVersions },
    { label: 'Verified', value: verified },
    { label: 'Pending review', value: pending },
  ];

  return (
    <div className="flex min-h-96 w-full min-w-0 max-w-full flex-col gap-3 p-2">
      <div className="flex gap-1 rounded-md border border-border bg-card p-1">
        {[
          {
            id: 'sources',
            label: 'Sources',
            icon: BookOpen,
          },
          {
            id: 'search',
            label: 'Search knowledge',
            icon: Search,
          },
        ].map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            aria-pressed={tab === id}
            onClick={() => setTab(id)}
            className={`flex items-center gap-2 rounded-sm px-3 py-2 text-xs ${
              tab === id
                ? 'bg-accent text-accent-foreground'
                : 'text-muted-foreground hover:bg-muted'
            }`}
          >
            <Icon size={14} />
            {label}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
        {metrics.map((metric) => (
          <div key={metric.label} className="rounded-md border border-border bg-card p-3">
            <div className="text-xs text-muted-foreground">{metric.label}</div>

            <div className="mt-2 text-xl font-semibold">{metric.value}</div>
          </div>
        ))}
      </div>

      {tab === 'sources' && (
        <>
          {error && (
            <div
              role="alert"
              className="rounded-md border border-destructive p-2 text-xs text-destructive"
            >
              {error}
            </div>
          )}

          <SplitView
            className="min-h-80"
            details={
              selected ? (
                <KnowledgeSourcePanel
                  key={selected.id}
                  source={selected}
                  onClose={() => setSelectedId(null)}
                  onUpdated={() => void reload()}
                />
              ) : undefined
            }
          >
            <div className="min-w-0">
              <TableToolbar
                search={search}
                onSearchChange={setSearch}
                placeholder="Search MIRA sources..."
                actions={
                  <IconButton
                    icon={RefreshCw}
                    label="Refresh knowledge sources"
                    disabled={loading}
                    onClick={() => void reload()}
                  />
                }
              />

              {loading && sources.length === 0 ? (
                <LoadingState message="Loading MIRA knowledge sources..." />
              ) : (
                <DataTable
                  columns={columns}
                  data={sources}
                  search={search}
                  selectedId={selectedId}
                  getRowId={(row) => row.id}
                  onRowClick={(row) => setSelectedId(row.id)}
                  pageSize={25}
                  emptyMessage="No knowledge sources registered."
                />
              )}
            </div>
          </SplitView>
        </>
      )}

      {tab === 'search' && <KnowledgeSearch />}
    </div>
  );
}
