import React, { useEffect, useState } from 'react';
import { Building2, RefreshCw, Check } from 'lucide-react';

import { DetailPanel } from '@/components/common/detail-panel';
import { IconButton } from '@/components/common/icon-button';
import { LoadingState } from '@/components/common/loading-state';
import { EmptyState } from '@/components/common/empty-state';
import { Input } from '@/components/ui/input';
import CompanyAgentAccess from './CompanyAgentAccess.jsx';

export default function CompanyDirectory({ connection, selectedCompany, onSelect, onClose }) {
  const [companies, setCompanies] = useState([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let active = true;

    setLoading(true);
    setError('');
    setCompanies([]);

    async function loadCompanies() {
      try {
        const result = await window.orbit.invoices.options({
          connection: connection.id,
        });

        if (result.error) {
          throw new Error(result.error);
        }

        if (active) {
          setCompanies(result.data.companies || []);
        }
      } catch (err) {
        if (active) {
          setError(err.message);
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    void loadCompanies();

    return () => {
      active = false;
    };
  }, [connection.id, connection.revision, revision]);

  const records = companies.filter((company) =>
    company.name.toLowerCase().includes(search.trim().toLowerCase()),
  );

  return (
    <DetailPanel
      title={connection.name}
      description={connection.database}
      onClose={onClose}
      actions={
        <IconButton
          icon={RefreshCw}
          label="Refresh companies"
          disabled={loading}
          onClick={() => setRevision((value) => value + 1)}
        />
      }
    >
      <div className="mb-3">
        <Input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search companies..."
          aria-label="Search companies"
          className="h-8 text-xs"
        />
      </div>

      {error && (
        <div
          role="alert"
          className="mb-3 rounded-md border border-destructive p-2 text-xs text-destructive"
        >
          {error}
        </div>
      )}

      {loading ? (
        <LoadingState message="Retrieving Odoo companies..." />
      ) : error ? null : records.length === 0 ? (
        <EmptyState
          icon={Building2}
          title="No companies found"
          description="No matching companies are available."
        />
      ) : (
        <div className="space-y-1.5">
          {records.map((company) => {
            const selected =
              selectedCompany?.connection_id === connection.id &&
              selectedCompany?.company_id === company.id;

            return (
              <button
                key={company.id}
                type="button"
                aria-pressed={selected}
                onClick={() =>
                  onSelect({
                    connection_id: connection.id,
                    connection_name: connection.name,
                    connection_revision: connection.revision,
                    company_id: company.id,
                    company_name: company.name,
                    currency_id: company.currency_id?.[0] || null,
                    currency_name: company.currency_id?.[1] || '',
                  })
                }
                className={`flex w-full items-center gap-3 rounded-md border border-border px-3 py-2 text-left transition-colors ${
                  selected ? 'bg-accent text-accent-foreground' : 'bg-card hover:bg-muted'
                }`}
              >
                <Building2 size={17} className="shrink-0 text-muted-foreground" />

                <div className="min-w-0 flex-1">
                  <div className="text-xs font-medium">{company.name}</div>

                  <div className="mt-1 text-[11px] text-muted-foreground">
                    ID: {company.id}
                    {' · '}
                    {company.currency_id?.[1] || 'Currency unavailable'}
                  </div>
                </div>

                {selected && <Check size={15} className="shrink-0" />}
              </button>
            );
          })}
        </div>
      )}

      {!loading && !error && (
        <div className="mt-3 text-xs text-muted-foreground">
          {records.length} of {companies.length} companies
        </div>
      )}
      {!loading &&
        !error &&
        selectedCompany?.connection_id === connection.id &&
        selectedCompany?.connection_revision === connection.revision &&
        companies.some((company) => company.id === selectedCompany.company_id) && (
          <CompanyAgentAccess
            key={`${connection.id}:${connection.revision}:${selectedCompany.company_id}`}
            company={selectedCompany}
          />
        )}
    </DetailPanel>
  );
}
