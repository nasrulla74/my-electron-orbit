import React, { useEffect, useState } from 'react';

import { Building2, RefreshCw, BookOpen, BookMarked } from 'lucide-react';

import { DataTable } from '@/components/common/data-table';
import { TableToolbar } from '@/components/common/table-toolbar';
import { IconButton } from '@/components/common/icon-button';
import { LoadingState } from '@/components/common/loading-state';
import { EmptyState } from '@/components/common/empty-state';
import { StatusIndicator } from '@/components/common/status-indicator';

const accountTypes = {
  asset_receivable: 'Receivable',
  asset_cash: 'Bank and Cash',
  asset_current: 'Current Assets',
  asset_non_current: 'Non-current Assets',
  asset_prepayments: 'Prepayments',
  asset_fixed: 'Fixed Assets',
  liability_payable: 'Payable',
  liability_credit_card: 'Credit Card',
  liability_current: 'Current Liabilities',
  liability_non_current: 'Non-current Liabilities',
  equity: 'Equity',
  equity_unaffected: 'Current Year Earnings',
  income: 'Income',
  income_other: 'Other Income',
  expense: 'Expenses',
  expense_depreciation: 'Depreciation',
  expense_direct_cost: 'Cost of Revenue',
  off_balance: 'Off-balance Sheet',
};

const journalTypes = {
  sale: 'Sales',
  purchase: 'Purchase',
  cash: 'Cash',
  bank: 'Bank',
  general: 'Miscellaneous',
  credit: 'Credit Card',
};

function renderStatus(active) {
  return (
    <StatusIndicator
      label={active === null ? 'Unknown' : active ? 'Active' : 'Inactive'}
      tone={active ? 'success' : 'neutral'}
    />
  );
}

const accountColumns = [
  {
    accessorKey: 'code',
    header: 'Code',
    cell: ({ getValue }) => <span className="font-medium">{getValue()}</span>,
  },
  {
    accessorKey: 'name',
    header: 'Account Name',
  },
  {
    id: 'account_type',
    header: 'Account Type',
    accessorFn: (row) => accountTypes[row.account_type] || row.account_type,
  },
  {
    accessorKey: 'currency',
    header: 'Currency',
    cell: ({ getValue }) => getValue() || '—',
  },
  {
    id: 'reconcile',
    header: 'Reconcile',
    accessorFn: (row) => (row.reconcile ? 'Yes' : 'No'),
  },
  {
    id: 'status',
    header: 'Status',
    accessorFn: (row) => (row.active === null ? 'Unknown' : row.active ? 'Active' : 'Inactive'),
    cell: ({ row }) => renderStatus(row.original.active),
  },
];

const journalColumns = [
  {
    accessorKey: 'code',
    header: 'Code',
  },
  {
    accessorKey: 'name',
    header: 'Journal',
  },
  {
    id: 'type',
    header: 'Type',
    accessorFn: (row) => journalTypes[row.type] || row.type,
  },
  {
    accessorKey: 'currency',
    header: 'Currency',
    cell: ({ getValue }) => getValue() || '—',
  },
  {
    id: 'status',
    header: 'Status',
    accessorFn: (row) => (row.active ? 'Active' : 'Inactive'),
    cell: ({ row }) => renderStatus(row.original.active),
  },
];

export default function AccountingCatalogue({ company, onSelectCompany }) {
  const [tab, setTab] = useState('accounts');
  const [catalogue, setCatalogue] = useState(null);
  const [search, setSearch] = useState('');
  const [includeInactive, setIncludeInactive] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    if (!company) return;

    let active = true;

    setLoading(true);
    setCatalogue(null);
    setError('');

    async function load() {
      try {
        const result = await window.orbit.accounting.getCatalogue({
          connection_id: company.connection_id,
          company_id: company.company_id,
        });

        if (result.error) {
          throw new Error(result.error);
        }

        if (active) {
          setCatalogue(result.data);
        }
      } catch (err) {
        if (active) setError(err.message);
      } finally {
        if (active) setLoading(false);
      }
    }

    void load();

    return () => {
      active = false;
    };
  }, [company?.connection_id, company?.connection_revision, company?.company_id, revision]);

  if (!company) {
    return (
      <EmptyState
        icon={Building2}
        title="No company selected"
        description="Select an authorized Odoo company to view its accounts and journals."
        action={
          <button
            type="button"
            className="rounded-md border border-border px-3 py-2 text-xs hover:bg-muted"
            onClick={onSelectCompany}
          >
            Select company
          </button>
        }
      />
    );
  }

  const records = (tab === 'accounts' ? catalogue?.accounts : catalogue?.journals) || [];

  const filtered = records.filter((row) => includeInactive || row.active !== false);

  const tabs = [
    {
      id: 'accounts',
      label: 'Chart of Accounts',
      icon: BookOpen,
    },
    {
      id: 'journals',
      label: 'Journals',
      icon: BookMarked,
    },
  ];

  return (
    <div className="min-w-0">
      <div className="flex items-center justify-between border-b border-border p-2">
        <div className="flex gap-1">
          {tabs.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              aria-pressed={tab === id}
              onClick={() => {
                setTab(id);
                setSearch('');
              }}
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

        <IconButton
          icon={RefreshCw}
          label="Refresh accounts and journals"
          disabled={loading}
          onClick={() => setRevision((value) => value + 1)}
        />
      </div>

      <TableToolbar
        search={search}
        onSearchChange={setSearch}
        placeholder={tab === 'accounts' ? 'Search accounts...' : 'Search journals...'}
        filters={
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            <input
              type="checkbox"
              className="size-3.5"
              checked={includeInactive}
              onChange={(event) => setIncludeInactive(event.target.checked)}
            />
            Include inactive
          </label>
        }
      />

      {error && (
        <div
          role="alert"
          className="m-3 rounded-md border border-destructive p-2 text-xs text-destructive"
        >
          {error}
        </div>
      )}

      {loading ? (
        <LoadingState message="Reading accounting configuration from Odoo..." />
      ) : error ? null : (
        <DataTable
          key={tab}
          columns={tab === 'accounts' ? accountColumns : journalColumns}
          data={filtered}
          search={search}
          getRowId={(row) => String(row.id)}
          pageSize={25}
          emptyMessage="No accounting records found."
        />
      )}

      <div className="flex items-center justify-between gap-2 px-3 py-2 text-xs text-muted-foreground">
        <span>{company.company_name} · Read-only</span>

        {catalogue?.retrieved_at && (
          <span>Retrieved: {new Date(catalogue.retrieved_at).toLocaleString()}</span>
        )}
      </div>
    </div>
  );
}
