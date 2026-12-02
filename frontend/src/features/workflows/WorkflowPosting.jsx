import React, { useRef, useState } from 'react';
import { ShieldCheck, LoaderCircle, CheckCircle2, Send } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { DetailSection, DetailField } from '@/components/common/detail-section';
import WorkflowOdooStatus from './WorkflowOdooStatus.jsx';

export default function WorkflowPosting({ document, draft, busy, onProcessingChange, onUpdated }) {
  const [processing, setProcessing] = useState(false);
  const [plan, setPlan] = useState(null);
  const [error, setError] = useState('');
  const [blocked, setBlocked] = useState(false);
  const [recordPayment, setRecordPayment] = useState(false);

  const [attachImage, setAttachImage] = useState(['png', 'jpg'].includes(document.extension));

  const running = useRef(false);

  const validPlan =
    plan &&
    plan.review === draft &&
    plan.attachImage === attachImage &&
    plan.recordPayment === recordPayment &&
    document.state === 'scanned';

  const isVendorBill = document.data?.source_kind === 'in_invoice';

  const documentLabel = isVendorBill ? 'vendor bill' : 'invoice';

  async function verify() {
    if (busy || running.current || blocked) return;

    running.current = true;
    setProcessing(true);
    setError('');
    setPlan(null);
    onProcessingChange?.(true);

    try {
      const snapshot = JSON.parse(document.workflow_snapshot);

      // Automatically save corrections.

      const saved = await window.orbit.invoices.saveWorkflowReview({
        id: document.id,
        review_text: draft,
      });

      if (saved.error) {
        throw new Error(saved.error);
      }

      await onUpdated?.(saved.data);

      const missing = saved.data.data.missing || [];

      if (missing.length) {
        throw new Error('Complete required fields: ' + missing.join(', '));
      }

      // Validate accounting information.

      const reviewedText = saved.data.data.review_text;

      const response = await window.orbit.invoices.prepare({
        id: document.id,
        connection: snapshot.connection_id,
        company: snapshot.company_id,
        kind: snapshot.document_type,
        review_text: reviewedText,
        attach_image: attachImage,
        post: true,
        record_payment: recordPayment,
      });

      if (response.error) {
        throw new Error(response.error);
      }

      setPlan({
        value: response.data,
        review: reviewedText,
        attachImage,
        recordPayment,
      });
    } catch (err) {
      setError(err.message);
    } finally {
      running.current = false;
      setProcessing(false);
      onProcessingChange?.(false);
    }
  }

  async function postDocument() {
    if (busy || running.current || !validPlan || blocked) {
      return;
    }

    running.current = true;
    setProcessing(true);
    setError('');
    onProcessingChange?.(true);

    try {
      const response = await window.orbit.invoices.commit({
        id: document.id,
        token: plan.value.token,
        confirmed: true,
      });

      if (response.error) {
        throw new Error(response.error);
      }

      setPlan(null);

      await onUpdated?.(response.data);

      if (response.data.state !== 'posted') {
        setError(
          'Document was not posted. Inspect the saved Odoo draft or import history before trying again.',
        );
      }
    } catch (err) {
      setError(err.message);
      setPlan(null);

      // Check the actual state before allowing another attempt.

      try {
        const latest = await window.orbit.invoices.get({
          id: document.id,
        });

        if (latest.error) {
          throw new Error(latest.error);
        }

        await onUpdated?.(latest.data);
      } catch {
        setBlocked(true);
      }
    } finally {
      running.current = false;
      setProcessing(false);
      onProcessingChange?.(false);
    }
  }

  if (document.state !== 'scanned') {
    return (
      <WorkflowOdooStatus
        document={document}
        busy={busy}
        operationError={error}
        onProcessingChange={onProcessingChange}
        onUpdated={onUpdated}
      />
    );
  }

  return (
    <div className="workflow-validation">
      <strong>Odoo processing</strong>

      {error && (
        <div
          role="alert"
          className="rounded-md border border-destructive p-2 text-xs text-destructive"
        >
          {error}
        </div>
      )}

      {blocked && (
        <p className="text-xs text-muted-foreground">
          Posting status could not be verified. Reopen this import and inspect Odoo before
          continuing.
        </p>
      )}

      {document.state !== 'scanned' && (
        <p className="text-xs text-muted-foreground">
          Current status: {document.state}. Inspect the existing record before continuing.
        </p>
      )}

      {document.state === 'scanned' && !blocked && (
        <>
          {['png', 'jpg'].includes(document.extension) && (
            <label className="workflow-checkbox">
              <input
                type="checkbox"
                checked={attachImage}
                disabled={busy || processing}
                onChange={(event) => {
                  setAttachImage(event.target.checked);
                  setPlan(null);
                }}
              />
              Attach original image
            </label>
          )}

          <label className="workflow-checkbox">
            <input
              type="checkbox"
              checked={recordPayment}
              disabled={busy || processing}
              onChange={(event) => {
                setRecordPayment(event.target.checked);
                setPlan(null);
              }}
            />
            Register payment after posting
          </label>
          {!validPlan && (
            <Button
              type="button"
              className="w-full"
              disabled={busy || processing || !draft.trim()}
              onClick={verify}
            >
              {processing ? (
                <LoaderCircle size={14} className="animate-spin" />
              ) : (
                <ShieldCheck size={14} />
              )}

              {processing ? 'Verifying...' : `Verify & post ${documentLabel}`}
            </Button>
          )}

          {validPlan && (
            <>
              <DetailSection title="Verified accounting information">
                <DetailField label="Company">{plan.value.summary.company}</DetailField>

                <DetailField label="Journal">{plan.value.summary.journal}</DetailField>

                <DetailField label="Customer / Vendor">{plan.value.summary.contact}</DetailField>

                <DetailField label="Reference">{plan.value.summary.reference || '—'}</DetailField>

                <DetailField label="Total">
                  {plan.value.summary.currency} {plan.value.summary.total}
                </DetailField>
              </DetailSection>

              {plan.value.summary.new_contact && (
                <p className="text-xs text-amber-600">A new customer or vendor will be created.</p>
              )}

              <DetailSection title="Matched invoice lines">
                {plan.value.summary.lines.map((line, index) => (
                  <div key={index} className="space-y-1 rounded-md border border-border p-2">
                    <div className="font-medium">{line.product}</div>

                    {line.new_product && <span className="text-amber-600">New product</span>}

                    <div>
                      {line.quantity} × {line.price}
                    </div>

                    <div className="text-muted-foreground">{line.account}</div>

                    <div className="text-muted-foreground">Taxes: {line.taxes}</div>
                  </div>
                ))}
              </DetailSection>
              {plan.value.summary.payment && (
                <DetailSection title="Payment information">
                  <DetailField label="Journal">{plan.value.summary.payment.journal}</DetailField>

                  <DetailField label="Method">{plan.value.summary.payment.method}</DetailField>

                  <DetailField label="Payment date">{plan.value.summary.payment.date}</DetailField>

                  <DetailField label="Amount">
                    {plan.value.summary.currency} {plan.value.summary.payment.amount}
                  </DetailField>
                </DetailSection>
              )}
              <Button
                type="button"
                className="w-full"
                disabled={busy || processing}
                onClick={postDocument}
              >
                {processing ? (
                  <LoaderCircle size={14} className="animate-spin" />
                ) : (
                  <Send size={14} />
                )}

                {processing
                  ? 'Processing...'
                  : recordPayment
                    ? `Post ${documentLabel} & register payment`
                    : `Confirm ${documentLabel} posting`}
              </Button>

              <Button
                type="button"
                variant="outline"
                disabled={busy || processing}
                onClick={() => setPlan(null)}
              >
                Cancel verification
              </Button>
            </>
          )}
        </>
      )}
    </div>
  );
}
