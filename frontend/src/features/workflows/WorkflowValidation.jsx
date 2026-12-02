import React, { useEffect, useState } from 'react';
import { ShieldCheck, LoaderCircle } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { StatusIndicator } from '@/components/common/status-indicator';

export default function WorkflowValidation({
  document,
  busy,
  dirty,
  onProcessingChange,
  onValidated,
}) {
  const [validating, setValidating] = useState(false);
  const [plan, setPlan] = useState(null);
  const [error, setError] = useState('');

  const [attachImage, setAttachImage] = useState(['png', 'jpg'].includes(document.extension));

  const review = document.data?.review_text || '';
  const missing = document.data?.missing || [];

  const canValidate =
    document.state === 'scanned' &&
    !!document.data?.workflow_extraction &&
    !!document.data?.workflow_review?.complete &&
    missing.length === 0 &&
    !dirty;

  useEffect(() => {
    setPlan(null);
    setError('');
  }, [review, dirty, attachImage]);

  async function validate() {
    if (busy || validating || !canValidate) return;

    setValidating(true);
    setError('');
    setPlan(null);
    onProcessingChange?.(true);

    try {
      const snapshot = JSON.parse(document.workflow_snapshot);

      const response = await window.orbit.invoices.prepare({
        id: document.id,
        connection: snapshot.connection_id,
        company: snapshot.company_id,
        kind: snapshot.document_type,
        review_text: review,
        attach_image: attachImage,
        post: false,
        record_payment: false,
      });

      if (response.error) {
        throw new Error(response.error);
      }

      setPlan(response.data);
      onValidated?.(response.data);
    } catch (err) {
      setError(err.message);
    } finally {
      setValidating(false);
      onProcessingChange?.(false);
    }
  }

  if (document.state !== 'scanned') {
    return null;
  }

  return (
    <div className="workflow-validation">
      <div className="flex items-center justify-between gap-2">
        <strong>Odoo validation</strong>

        <StatusIndicator
          label={validating ? 'Validating' : plan ? 'Validated' : 'Pending'}
          tone={validating ? 'info' : plan ? 'success' : 'neutral'}
        />
      </div>

      {!canValidate && (
        <p className="text-xs text-muted-foreground">
          {dirty
            ? 'Save your review changes first.'
            : 'Complete extraction and save the reviewed data before validation.'}
        </p>
      )}

      {['png', 'jpg'].includes(document.extension) && (
        <label className="workflow-checkbox">
          <input
            type="checkbox"
            checked={attachImage}
            disabled={busy || validating}
            onChange={(event) => setAttachImage(event.target.checked)}
          />
          Attach source image to Odoo
        </label>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-md border border-destructive p-2 text-xs text-destructive"
        >
          {error}
        </div>
      )}

      <Button
        type="button"
        variant="outline"
        className="w-full"
        disabled={busy || validating || !canValidate}
        onClick={validate}
      >
        {validating ? (
          <LoaderCircle size={14} className="animate-spin" />
        ) : (
          <ShieldCheck size={14} />
        )}

        {validating ? 'Validating...' : 'Validate with Odoo'}
      </Button>

      {plan && (
        <div className="rounded-md border border-border bg-muted p-2 text-xs">
          <strong>Validation successful</strong>

          <p className="mt-1 text-muted-foreground">Accounting records matched successfully.</p>

          <p className="mt-1">
            Total: {plan.summary.currency} {plan.summary.total}
          </p>
        </div>
      )}
    </div>
  );
}
