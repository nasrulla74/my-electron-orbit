import React, { useState } from 'react';
import { Building2 } from 'lucide-react';

import { PageHeader } from '@/components/common/page-header';
import { EmptyState } from '@/components/common/empty-state';

import { accountingSections } from './accounting-sections';
import AccountingConnections from './AccountingConnections.jsx';
import { SplitView } from '@/components/common/split-view';
import CompanyDirectory from './CompanyDirectory.jsx';
import AccountingContextBar from './AccountingContextBar.jsx';
import { getAccountingPeriod } from './accounting-period';
import FinancialOverview from './FinancialOverview.jsx';
import AccountingCatalogue from './AccountingCatalogue.jsx';
import TransactionsPage from './TransactionsPage.jsx';
import KnowledgePage from './knowledge/KnowledgePage.jsx';

export default function AccountingPage() {
  const [activeSection, setActiveSection] = useState('overview');
  const [selectedConnection, setSelectedConnection] = useState(null);
  const [selectedCompany, setSelectedCompany] = useState(null);
  const [period, setPeriod] = useState(() => getAccountingPeriod('this-year'));

  const section =
    accountingSections.find((item) => item.id === activeSection) || accountingSections[0];

  function selectConnection(connection) {
    if (
      selectedConnection?.id !== connection.id ||
      selectedConnection?.revision !== connection.revision
    ) {
      setSelectedCompany(null);
    }

    setSelectedConnection(connection);
  }

  function clearConnection() {
    setSelectedConnection(null);
    setSelectedCompany(null);
  }

  return (
    <section className="flex h-full min-h-0 min-w-0 flex-col gap-3">
      <PageHeader
        title="Accounting"
        description="Multi-company accounting and Maldives tax management."
      />

      <AccountingContextBar
        company={selectedCompany}
        connection={selectedConnection}
        period={period}
        onPeriodChange={setPeriod}
        onSelectCompany={() => setActiveSection('companies')}
      />

      <div
        aria-label="Accounting sections"
        className="flex shrink-0 flex-wrap gap-1 rounded-md border border-border bg-card p-1"
      >
        {accountingSections.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            aria-pressed={activeSection === id}
            onClick={() => setActiveSection(id)}
            className={`flex items-center gap-1.5 rounded-sm px-2.5 py-2 text-xs transition-colors ${
              activeSection === id
                ? 'bg-accent text-accent-foreground'
                : 'text-muted-foreground hover:bg-muted hover:text-foreground'
            }`}
          >
            <Icon size={14} />
            {label}
          </button>
        ))}
      </div>

      <div className="min-h-0 flex-1 overflow-auto rounded-md border border-border bg-card">
        <div className="border-b border-border px-3 py-2">
          <h2 className="text-sm font-medium">{section.label}</h2>

          <p className="mt-0.5 text-xs text-muted-foreground">{section.description}</p>
        </div>

        {activeSection === 'overview' ? (
          <FinancialOverview
            company={selectedCompany}
            period={period}
            onNavigate={setActiveSection}
          />
        ) : activeSection === 'knowledge' ? (
          <KnowledgePage />
        ) : activeSection === 'invoices' ? (
          <TransactionsPage
            key={JSON.stringify([
              'invoices',
              selectedCompany?.connection_id,
              selectedCompany?.connection_revision,
              selectedCompany?.company_id,
              period.date_from,
              period.date_to,
            ])}
            mode="invoices"
            company={selectedCompany}
            period={period}
            onSelectCompany={() => setActiveSection('companies')}
          />
        ) : activeSection === 'transactions' ? (
          <TransactionsPage
            key={JSON.stringify([
              selectedCompany?.connection_id,
              selectedCompany?.connection_revision,
              selectedCompany?.company_id,
              period.date_from,
              period.date_to,
            ])}
            company={selectedCompany}
            period={period}
            onSelectCompany={() => setActiveSection('companies')}
          />
        ) : activeSection === 'accounts' ? (
          <AccountingCatalogue
            key={
              selectedCompany
                ? `${selectedCompany.connection_id}:${selectedCompany.connection_revision}:${selectedCompany.company_id}`
                : 'no-company'
            }
            company={selectedCompany}
            onSelectCompany={() => setActiveSection('companies')}
          />
        ) : activeSection === 'companies' ? (
          <SplitView
            className="min-h-80"
            details={
              selectedConnection ? (
                <CompanyDirectory
                  key={`${selectedConnection.id}:${selectedConnection.revision}`}
                  connection={selectedConnection}
                  selectedCompany={selectedCompany}
                  onSelect={setSelectedCompany}
                  onClose={clearConnection}
                />
              ) : undefined
            }
          >
            <AccountingConnections
              selectedId={selectedConnection?.id}
              onSelect={selectConnection}
            />
          </SplitView>
        ) : (
          <EmptyState
            icon={section.icon}
            title={
              activeSection === 'overview' ? 'No company selected' : `${section.label} workspace`
            }
            description={
              activeSection === 'overview'
                ? 'Select an Odoo connection and company to continue.'
                : 'This section will be activated in an upcoming development step.'
            }
          />
        )}
      </div>
    </section>
  );
}
