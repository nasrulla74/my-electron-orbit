import React from 'react';

import {
  Building2,
  TrendingUp,
  TrendingDown,
  Wallet,
  Landmark,
  ArrowDownLeft,
  ArrowUpRight,
  ReceiptText,
  ShieldCheck,
  Bot,
  ArrowRight,
} from 'lucide-react';

import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/common/empty-state';

import { isValidAccountingPeriod } from './accounting-period';
import CompanyConnectionStatus from './CompanyConnectionStatus.jsx';
const metrics = [
  {
    label: 'Revenue',
    icon: TrendingUp,
    description: 'Income for selected period',
  },
  {
    label: 'Expenses',
    icon: TrendingDown,
    description: 'Expenses for selected period',
  },
  {
    label: 'Net profit / loss',
    icon: Wallet,
    description: 'Accounting profit or loss',
  },
  {
    label: 'Cash and bank',
    icon: Landmark,
    description: 'Balance at period end',
  },
  {
    label: 'Receivables',
    icon: ArrowDownLeft,
    description: 'Outstanding customer balances',
  },
  {
    label: 'Payables',
    icon: ArrowUpRight,
    description: 'Outstanding supplier balances',
  },
  {
    label: 'Unreconciled items',
    icon: ReceiptText,
    description: 'Transactions requiring review',
    count: true,
  },
  {
    label: 'Income tax',
    icon: ShieldCheck,
    description: 'Tax estimate for applicable period',
  },
];

const shortcuts = [
  {
    id: 'accountant',
    label: 'Consult Accountant',
    description: 'Request accounting advice and analysis.',
    icon: Bot,
  },
  {
    id: 'transactions',
    label: 'Review Transactions',
    description: 'Inspect accounting records.',
    icon: ReceiptText,
  },
  {
    id: 'reconciliation',
    label: 'Bank Reconciliation',
    description: 'Review outstanding bank transactions.',
    icon: Landmark,
  },
  {
    id: 'tax-compliance',
    label: 'Tax Compliance',
    description: 'Review MIRA tax obligations.',
    icon: ShieldCheck,
  },
];

export default function FinancialOverview({ company, period, onNavigate }) {
  if (!company) {
    return (
      <EmptyState
        icon={Building2}
        title="No company selected"
        description="Select an Odoo company to view its financial overview."
        action={
          <Button size="sm" variant="outline" onClick={() => onNavigate('companies')}>
            Select company
          </Button>
        }
      />
    );
  }

  if (!isValidAccountingPeriod(period)) {
    return (
      <EmptyState
        title="Invalid accounting period"
        description="Select a valid start and end date."
      />
    );
  }

  return (
    <div className="space-y-4 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold">{company.company_name}</h3>

          <p className="mt-1 text-xs text-muted-foreground">
            {period.date_from} to {period.date_to}
          </p>
        </div>

        <span className="rounded-md border border-border px-2 py-1 text-xs text-muted-foreground">
          Awaiting financial data
        </span>
      </div>
      <CompanyConnectionStatus
        key={`${company.connection_id}:${company.connection_revision}:${company.company_id}`}
        company={company}
      />
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {metrics.map(({ label, icon: Icon, description, count }) => (
          <div key={label} className="space-y-3 rounded-md border border-border bg-card p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium">{label}</span>

              <Icon size={16} className="text-muted-foreground" />
            </div>

            <div className="text-xl font-semibold">
              {count ? '—' : `${company.currency_name || ''} —`}
            </div>

            <div className="text-[11px] text-muted-foreground">{description}</div>
          </div>
        ))}
      </div>

      <section className="rounded-md border border-border">
        <div className="border-b border-border px-3 py-2">
          <h3 className="text-sm font-medium">Accounting alerts</h3>
        </div>

        <div className="p-4 text-xs text-muted-foreground">
          Financial checks have not yet been performed.
        </div>
      </section>

      <section className="space-y-2">
        <h3 className="text-sm font-medium">Quick actions</h3>

        <div className="grid grid-cols-2 gap-2">
          {shortcuts.map(({ id, label, description, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => onNavigate(id)}
              className="flex items-center gap-3 rounded-md border border-border bg-card p-3 text-left transition-colors hover:bg-muted"
            >
              <Icon size={18} className="shrink-0 text-muted-foreground" />

              <div className="min-w-0 flex-1">
                <div className="text-xs font-medium">{label}</div>

                <div className="mt-1 text-[11px] text-muted-foreground">{description}</div>
              </div>

              <ArrowRight size={14} className="text-muted-foreground" />
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
