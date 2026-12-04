import React, { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';

import { DetailPanel } from '@/components/common/detail-panel';
import { DetailSection, DetailField } from '@/components/common/detail-section';

import { IconButton } from '@/components/common/icon-button';
import { LoadingState } from '@/components/common/loading-state';
import { StatusIndicator } from '@/components/common/status-indicator';

function formatAmount(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return '—';
  }

  return value.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 8,
  });
}

export default function TransactionDetailPanel({ company, period, transaction, onClose }) {
  const [details, setDetails] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let active = true;

    setLoading(true);
    setDetails(null);
    setError('');

    async function load() {
      try {
        const result = await window.orbit.accounting.getTransaction({
          connection_id: company.connection_id,
          connection_revision: company.connection_revision,
          company_id: company.company_id,

          date_from: period.date_from,
          date_to: period.date_to,

          move_id: transaction.id,
        });

        if (result.error) {
          throw new Error(result.error);
        }

        if (active) {
          setDetails(result.data);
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

    void load();

    return () => {
      active = false;
    };
  }, [
    company.connection_id,
    company.connection_revision,
    company.company_id,
    period.date_from,
    period.date_to,
    transaction.id,
    revision,
  ]);

  return (
    <DetailPanel
      title={transaction.name || 'Transaction'}
      description="Journal entry details"
      onClose={onClose}
      actions={
        <IconButton
          icon={RefreshCw}
          label="Refresh transaction"
          disabled={loading}
          onClick={() => setRevision((value) => value + 1)}
        />
      }
    >
      {loading && <LoadingState message="Retrieving journal entry..." />}

      {error && (
        <div
          role="alert"
          className="rounded-md border border-destructive p-2 text-xs text-destructive"
        >
          {error}
        </div>
      )}

      {!loading && details && (
        <>
          <DetailSection title="Transaction information">
            <DetailField label="Number">{details.name || '—'}</DetailField>

            <DetailField label="Date">{details.date}</DetailField>

            <DetailField label="Reference">{details.reference || '—'}</DetailField>

            <DetailField label="Journal">{details.journal_name || '—'}</DetailField>

            <DetailField label="Partner">{details.partner_name || '—'}</DetailField>

            <DetailField label="Currency">{details.currency || '—'}</DetailField>

            <DetailField label="Status">
              <StatusIndicator
                label={details.state}
                tone={
                  details.state === 'posted'
                    ? 'success'
                    : details.state === 'draft'
                      ? 'warning'
                      : 'neutral'
                }
              />
            </DetailField>
          </DetailSection>

          <DetailSection title={`Journal items (${details.lines.length})`}>
            <p className="mb-2 text-[11px] text-muted-foreground">
              Debit, credit and balance are expressed in the company base currency:{' '}
              {company.currency_name || 'Unavailable'}.
            </p>

            <div className="space-y-2">
              {details.lines.map((line) => (
                <div key={line.id} className="space-y-2 rounded-md border border-border p-2">
                  <div className="text-xs font-medium">
                    {line.account_name || 'Non-accounting line'}
                  </div>

                  {line.label && (
                    <div className="break-words text-[11px] text-muted-foreground">
                      {line.label}
                    </div>
                  )}

                  {line.partner_name && (
                    <div className="text-[11px] text-muted-foreground">{line.partner_name}</div>
                  )}

                  <div className="grid grid-cols-3 gap-2 rounded-sm bg-muted p-2">
                    <div>
                      <div className="text-[10px] text-muted-foreground">Debit</div>

                      <div className="mt-1 break-all text-xs font-medium tabular-nums">
                        {formatAmount(line.debit)}
                      </div>
                    </div>

                    <div>
                      <div className="text-[10px] text-muted-foreground">Credit</div>

                      <div className="mt-1 break-all text-xs font-medium tabular-nums">
                        {formatAmount(line.credit)}
                      </div>
                    </div>

                    <div>
                      <div className="text-[10px] text-muted-foreground">Balance</div>

                      <div className="mt-1 break-all text-xs font-medium tabular-nums">
                        {formatAmount(line.balance)}
                      </div>
                    </div>
                  </div>

                  {line.currency && line.currency !== company.currency_name && (
                    <div className="flex justify-between gap-2 text-[11px] text-muted-foreground">
                      <span>Foreign currency</span>

                      <span className="font-medium">
                        {line.currency} {formatAmount(line.amount_currency)}
                      </span>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </DetailSection>

          <DetailSection title="Source">
            <DetailField label="Company">{company.company_name}</DetailField>

            <DetailField label="Odoo record ID">{details.id}</DetailField>

            <DetailField label="Access mode">Read-only</DetailField>

            <DetailField label="Retrieved">
              {new Date(details.retrieved_at).toLocaleString()}
            </DetailField>
          </DetailSection>
        </>
      )}
    </DetailPanel>
  );
}
