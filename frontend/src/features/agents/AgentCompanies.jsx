import React, { useEffect, useState } from 'react';
import { Building2, RefreshCw, ShieldOff } from 'lucide-react';

import { IconButton } from '@/components/common/icon-button';
import { StatusIndicator } from '@/components/common/status-indicator';
import { LoadingState } from '@/components/common/loading-state';
import { EmptyState } from '@/components/common/empty-state';

export default function AgentCompanies({ agentId }) {
  const [companies, setCompanies] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let active = true;

    setLoading(true);
    setError('');

    async function load() {
      try {
        const result = await window.orbit.agents.listCompanies({
          agent_id: agentId,
        });

        if (result.error) {
          throw new Error(result.error);
        }

        if (active) {
          setCompanies(result.data || []);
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
  }, [agentId, revision]);

  const assignedCount = companies.filter(
    (company) => company.enabled && !company.requires_review,
  ).length;

  async function revoke(company) {
    if (saving) return;

    if (!window.confirm(`Revoke access to ${company.company_name}?`)) {
      return;
    }

    setSaving(true);
    setError('');

    try {
      const result = await window.orbit.agents.revokeCompany({
        agent_id: agentId,
        assignment_id: company.id,
      });

      if (result.error) {
        throw new Error(result.error);
      }

      setCompanies(result.data || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <span className="text-xs text-muted-foreground">{assignedCount} authorized companies</span>

        <IconButton
          icon={RefreshCw}
          label="Refresh company assignments"
          disabled={loading || saving}
          onClick={() => setRevision((value) => value + 1)}
        />
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-md border border-destructive p-2 text-xs text-destructive"
        >
          {error}
        </div>
      )}

      {loading ? (
        <LoadingState message="Loading companies..." />
      ) : companies.length === 0 ? (
        <EmptyState
          icon={Building2}
          title="No company assignments"
          description="Assign companies from Accounting → Companies."
        />
      ) : (
        <div className="space-y-2">
          {companies.map((company) => {
            const review = Boolean(company.enabled && company.requires_review);

            const assigned = Boolean(company.enabled && !review);

            return (
              <div key={company.id} className="space-y-2 rounded-md border border-border p-3">
                <div className="flex items-start gap-2">
                  <Building2 size={17} className="mt-0.5 shrink-0 text-muted-foreground" />

                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-medium">{company.company_name}</div>

                    <div className="mt-1 text-[11px] text-muted-foreground">
                      {company.connection_name}
                    </div>

                    <div className="text-[11px] text-muted-foreground">{company.database_name}</div>
                  </div>

                  {Boolean(company.enabled) && (
                    <IconButton
                      icon={ShieldOff}
                      label="Revoke company access"
                      disabled={saving || loading}
                      onClick={() => void revoke(company)}
                    />
                  )}
                </div>

                <div className="flex items-center justify-between">
                  <StatusIndicator
                    label={review ? 'Review required' : assigned ? 'Assigned' : 'Revoked'}
                    tone={review ? 'warning' : assigned ? 'success' : 'neutral'}
                  />

                  <span className="text-[11px] text-muted-foreground">
                    ID: {company.company_id}
                  </span>
                </div>

                {review && (
                  <p className="text-[11px] text-muted-foreground">
                    Reauthorize this company from the Accounting workspace.
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}

      <div className="text-[11px] text-muted-foreground">
        Company assignments are managed independently for each Odoo connection.
      </div>
    </div>
  );
}
