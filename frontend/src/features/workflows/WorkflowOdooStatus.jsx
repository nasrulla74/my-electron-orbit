import React, { useState } from 'react';
import { RefreshCw, AlertCircle } from 'lucide-react';

import { IconButton } from '@/components/common/icon-button';
import { StatusIndicator } from '@/components/common/status-indicator';
import { DetailSection, DetailField } from '@/components/common/detail-section';

export default function WorkflowOdooStatus({
  document,
  busy,
  onProcessingChange,
  onUpdated,
  operationError,
}) {
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const invoice = document.data?.invoice;
  const invoiceId = document.data?.invoice_id;
  const currency = invoice?.currency_id?.[1] || '';

  const status = document.state;

  const tone =
    status === 'posted'
      ? 'success'
      : ['failed', 'uncertain'].includes(status)
        ? 'danger'
        : 'neutral';

  async function refreshStatus() {
    if (busy || refreshing || !invoiceId) return;

    setRefreshing(true);
    setError('');
    onProcessingChange?.(true);

    try {
      const response = await window.orbit.invoices.refresh({
        id: document.id,
      });

      if (response.error) {
        throw new Error(response.error);
      }

      await onUpdated?.(response.data);
    } catch (err) {
      setError(err.message);
    } finally {
      setRefreshing(false);
      onProcessingChange?.(false);
    }
  }

  return (
    <div className="workflow-validation">
      <div className="flex items-center justify-between gap-2">
        <strong>Odoo status</strong>

        {invoiceId && (
          <IconButton
            icon={RefreshCw}
            label="Refresh Odoo status"
            disabled={busy || refreshing}
            className={refreshing ? 'animate-spin' : ''}
            onClick={refreshStatus}
          />
        )}
      </div>

      <DetailSection title="Processing information">
        <DetailField label="Import status">
          <StatusIndicator label={status} tone={tone} />
        </DetailField>

        <DetailField label="Last operation">{document.step || '—'}</DetailField>

        <DetailField label="Odoo record ID">{invoiceId || '—'}</DetailField>
      </DetailSection>

      {invoice && (
        <DetailSection title="Accounting information">
          <DetailField label="Reference">{invoice.name}</DetailField>

          <DetailField label="Document status">{invoice.state}</DetailField>

          <DetailField label="Total">
            {currency} {invoice.amount_total}
          </DetailField>

          <DetailField label="Amount due">
            {currency} {invoice.amount_residual}
          </DetailField>

          <DetailField label="Payment status">{invoice.payment_state}</DetailField>
        </DetailSection>
      )}

      {document.data?.total_matches === false && (
        <p className="text-xs text-destructive">
          The Odoo total differs from the reviewed document total. Inspect the Odoo record.
        </p>
      )}

      {(error || operationError || document.error) && (
        <div
          role="alert"
          className="rounded-md border border-destructive p-2 text-xs text-destructive"
        >
          {error || operationError || document.error}
        </div>
      )}

      {['failed', 'uncertain', 'working'].includes(status) && (
        <div className="flex items-start gap-2 rounded-md border border-border bg-muted p-2">
          <AlertCircle size={15} className="shrink-0 text-amber-500" />

          <div className="text-xs">
            Inspect the existing record in Odoo before attempting another import. Automatic retries
            are disabled.
          </div>
        </div>
      )}

      {status === 'draft' && (
        <p className="text-xs text-muted-foreground">
          An Odoo draft exists. Review it before posting.
        </p>
      )}
    </div>
  );
}
