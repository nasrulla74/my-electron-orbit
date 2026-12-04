import React, { useEffect, useState } from 'react';

import { Bot, ShieldCheck, ShieldOff } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { StatusIndicator } from '@/components/common/status-indicator';

const AGENT_ID = 'appeul-accountant-odoo';

export default function CompanyAgentAccess({ company }) {
  const [assignments, setAssignments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;

    async function loadAssignments() {
      try {
        const result = await window.orbit.agents.listCompanies({
          agent_id: AGENT_ID,
        });

        if (result.error) {
          throw new Error(result.error);
        }

        if (active) {
          setAssignments(result.data || []);
        }
      } catch (err) {
        if (active) setError(err.message);
      } finally {
        if (active) setLoading(false);
      }
    }

    void loadAssignments();

    return () => {
      active = false;
    };
  }, []);

  const assignment = assignments.find(
    (item) =>
      item.connection_id === company.connection_id &&
      Number(item.company_id) === Number(company.company_id),
  );

  const assigned = Boolean(assignment?.enabled && !assignment?.requires_review);

  const requiresReview = Boolean(assignment?.enabled && assignment?.requires_review);

  const status = requiresReview
    ? 'Review required'
    : assigned
      ? 'Assigned'
      : assignment
        ? 'Revoked'
        : 'Not assigned';

  async function assign() {
    if (saving) return;

    const confirmed = window.confirm(
      `Authorize Appeul Accountant to access ${company.company_name}?`,
    );

    if (!confirmed) return;

    setSaving(true);
    setError('');

    try {
      const result = await window.orbit.agents.assignCompany({
        agent_id: AGENT_ID,
        connection_id: company.connection_id,
        company_id: company.company_id,
      });

      if (result.error) {
        throw new Error(result.error);
      }

      setAssignments(result.data || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function revoke() {
    if (!assignment || saving) return;

    const confirmed = window.confirm(
      `Revoke Appeul Accountant's access to ${company.company_name}?`,
    );

    if (!confirmed) return;

    setSaving(true);
    setError('');

    try {
      const result = await window.orbit.agents.revokeCompany({
        agent_id: AGENT_ID,
        assignment_id: assignment.id,
      });

      if (result.error) {
        throw new Error(result.error);
      }

      setAssignments(result.data || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="mt-3 space-y-3 rounded-md border border-border bg-card p-3">
      <div className="flex items-center gap-2">
        <Bot size={17} className="text-muted-foreground" />

        <div className="min-w-0 flex-1">
          <div className="text-xs font-medium">Appeul Accountant</div>

          <div className="text-[11px] text-muted-foreground">Company authorization</div>
        </div>
      </div>

      <div className="space-y-2 text-xs">
        <div className="flex items-center justify-between gap-2">
          <span className="text-muted-foreground">Company</span>

          <span className="text-right font-medium">{company.company_name}</span>
        </div>

        <div className="flex items-center justify-between gap-2">
          <span className="text-muted-foreground">Access status</span>

          {loading ? (
            <span className="text-muted-foreground">Loading...</span>
          ) : (
            <StatusIndicator
              label={status}
              tone={requiresReview ? 'warning' : assigned ? 'success' : 'neutral'}
            />
          )}
        </div>
      </div>

      {requiresReview && (
        <p className="text-xs text-muted-foreground">
          The Odoo connection has changed. Review and authorize this company again.
        </p>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-md border border-destructive p-2 text-xs text-destructive"
        >
          {error}
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {!assigned && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={loading || saving}
            onClick={() => void assign()}
          >
            <ShieldCheck size={14} />

            {requiresReview ? 'Authorize again' : 'Assign company'}
          </Button>
        )}

        {assignment?.enabled === 1 && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={loading || saving}
            onClick={() => void revoke()}
          >
            <ShieldOff size={14} />
            Revoke access
          </Button>
        )}
      </div>

      <p className="text-[11px] leading-relaxed text-muted-foreground">
        Company authorization does not permit automatic financial modifications. Accounting tools
        and action approvals are managed separately.
      </p>
    </section>
  );
}
