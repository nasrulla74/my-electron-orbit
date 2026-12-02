import React, { useMemo } from 'react';
import { Plus } from 'lucide-react';

import { DataTable } from '@/components/common/data-table';
import { TableToolbar } from '@/components/common/table-toolbar';
import { IconButton } from '@/components/common/icon-button';
import { StatusIndicator } from '@/components/common/status-indicator';

function getName(profile) {
  return [profile.first_name, profile.middle_name, profile.last_name].filter(Boolean).join(' ');
}

export default function FamilyMemberDirectory({
  members,
  query,
  onQueryChange,
  archived,
  onArchivedChange,
  selectedId,
  onSelect,
  onAdd,
  canEdit,
  busy,
}) {
  const columns = useMemo(
    () => [
      {
        id: 'name',
        accessorFn: (row) => getName(row.profile),
        header: 'Member',
        cell: ({ row }) => {
          const profile = row.original.profile;

          return (
            <div className="flex items-center gap-2">
              {profile.photo ? (
                <img
                  src={profile.photo}
                  alt=""
                  className="size-7 shrink-0 rounded-md object-cover"
                />
              ) : (
                <div className="flex size-7 shrink-0 items-center justify-center rounded-md border border-border bg-muted text-xs font-medium">
                  {profile.first_name?.charAt(0).toUpperCase() || '?'}
                </div>
              )}

              <div className="min-w-0">
                <div className="font-medium">{getName(profile)}</div>

                {profile.visibility === 'private' && (
                  <div className="text-[10px] text-muted-foreground">Private</div>
                )}
              </div>
            </div>
          );
        },
      },
      {
        id: 'gender',
        accessorFn: (row) => row.profile.gender || '',
        header: 'Gender',
        cell: ({ getValue }) => getValue() || '—',
      },
      {
        id: 'birth_date',
        accessorFn: (row) => row.profile.birth_date || '',
        header: 'Date of birth',
        cell: ({ getValue }) => getValue() || '—',
      },
      {
        id: 'nationality',
        accessorFn: (row) => row.profile.nationality || '',
        header: 'Nationality',
        cell: ({ getValue }) => getValue() || '—',
      },
      {
        id: 'status',
        accessorFn: (row) => (row.archived ? 'Archived' : row.profile.living_status || 'Unknown'),
        header: 'Status',
        cell: ({ getValue }) => {
          const status = getValue();

          return (
            <StatusIndicator label={status} tone={status === 'Living' ? 'success' : 'neutral'} />
          );
        },
      },
    ],
    [],
  );

  return (
    <div className="family-directory min-w-0">
      <TableToolbar
        search={query}
        onSearchChange={onQueryChange}
        placeholder="Search family members..."
        filters={
          <label className="family-directory-filter">
            <input
              type="checkbox"
              checked={archived}
              onChange={(event) => onArchivedChange(event.target.checked)}
            />
            Include archived
          </label>
        }
        actions={
          canEdit && (
            <IconButton icon={Plus} label="Add family member" disabled={busy} onClick={onAdd} />
          )
        }
      />

      <DataTable
        columns={columns}
        data={members}
        selectedId={selectedId}
        getRowId={(row) => row.id}
        onRowClick={busy ? undefined : (row) => onSelect(row.id)}
        pageSize={20}
        emptyMessage="No family members found."
      />
    </div>
  );
}
