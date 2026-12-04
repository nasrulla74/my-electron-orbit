import React, { useEffect, useMemo, useState } from 'react';
import { Database, RefreshCw } from 'lucide-react';

import { DataTable } from '@/components/common/data-table';
import { TableToolbar } from '@/components/common/table-toolbar';
import { IconButton } from '@/components/common/icon-button';
import { LoadingState } from '@/components/common/loading-state';

export default function AccountingConnections({ selectedId, onSelect }) {
  const [connections, setConnections] = useState([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  async function reload() {
    setLoading(true);
    setError('');

    try {
      const result = await window.orbit.invoices.connections({});

      if (result.error) {
        throw new Error(result.error);
      }

      setConnections(result.data || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void reload();
  }, []);

  const columns = useMemo(
    () => [
      {
        accessorKey: 'name',
        header: 'Connection',
        cell: ({ row }) => (
          <div className="flex items-center gap-2">
            <Database size={15} className="text-muted-foreground" />

            <span className="font-medium">{row.original.name}</span>
          </div>
        ),
      },
      {
        accessorKey: 'origin',
        header: 'Odoo URL',
      },
      {
        accessorKey: 'database',
        header: 'Database',
      },
      {
        accessorKey: 'login',
        header: 'Username',
      },
    ],
    [],
  );

  return (
    <div className="min-w-0">
      <TableToolbar
        search={search}
        onSearchChange={setSearch}
        placeholder="Search Odoo connections..."
        actions={
          <IconButton
            icon={RefreshCw}
            label="Refresh connections"
            disabled={loading}
            onClick={() => void reload()}
          />
        }
      />

      {error && (
        <div
          role="alert"
          className="m-2 rounded-md border border-destructive p-2 text-xs text-destructive"
        >
          {error}
        </div>
      )}

      {loading ? (
        <LoadingState message="Loading Odoo connections..." />
      ) : (
        <DataTable
          columns={columns}
          data={connections}
          search={search}
          selectedId={selectedId}
          getRowId={(row) => row.id}
          onRowClick={onSelect}
          pageSize={20}
          emptyMessage="No saved Odoo connections."
        />
      )}

      <div className="px-3 py-2 text-xs text-muted-foreground">
        Connections are shared with the existing Workflows module.
      </div>
    </div>
  );
}
