import React, { useEffect, useRef, useState } from 'react';
import { Sparkles, LoaderCircle, Copy, CheckCircle2, AlertCircle, Save, Undo2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { IconButton } from '@/components/common/icon-button';
import { StatusIndicator } from '@/components/common/status-indicator';
import WorkflowPosting from './WorkflowPosting.jsx';

export default function WorkflowExtraction({
  document,
  busy,
  onProcessingChange,
  onExtracted,
  onDirtyChange,
}) {
  const [extracting, setExtracting] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);

  const running = useRef(false);

  const extraction = document.data?.workflow_extraction;
  const review = document.data?.review_text || '';
  const [draft, setDraft] = useState(review);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');

  const changed = draft !== review;

  useEffect(() => {
    onDirtyChange?.(changed);
  }, [changed, onDirtyChange]);

  useEffect(() => {
    setDraft(review);
    setCopied(false);
  }, [review]);
  const missing = document.data?.missing || [];

  async function extract() {
    if (busy || running.current) return;

    let snapshot;

    try {
      snapshot = JSON.parse(document.workflow_snapshot);
    } catch {
      setError('Workflow configuration is unavailable.');
      return;
    }

    const confirmed = window.confirm(
      `Send document text to ${snapshot.ai_provider} ` +
        `using ${snapshot.ai_model} for AI extraction?`,
    );

    if (!confirmed) return;

    running.current = true;
    setExtracting(true);
    setError('');
    onProcessingChange?.(true);

    try {
      const response = await window.orbit.invoices.extractWorkflow({
        id: document.id,
        confirmed: true,
      });

      if (response.error) {
        throw new Error(response.error);
      }

      await onExtracted?.(response.data);
    } catch (err) {
      setError(err.message);
    } finally {
      running.current = false;
      setExtracting(false);
      onProcessingChange?.(false);
    }
  }

  async function copyResult() {
    try {
      await navigator.clipboard.writeText(review);
      setCopied(true);
    } catch {
      setError('Unable to copy the extracted text.');
    }
  }

  async function saveReview() {
    if (busy || saving) return;

    setSaving(true);
    setError('');
    setNotice('');

    onProcessingChange?.(true);

    try {
      const response = await window.orbit.invoices.saveWorkflowReview({
        id: document.id,
        review_text: draft,
      });

      if (response.error) {
        throw new Error(response.error);
      }

      setDraft(response.data.data.review_text);

      await onExtracted?.(response.data);

      setNotice('Review saved successfully.');
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
      onProcessingChange?.(false);
    }
  }
  return (
    <div className="workflow-extraction">
      <div className="workflow-extraction-header">
        <strong>AI extraction</strong>

        <StatusIndicator
          label={extracting ? 'Processing' : extraction ? 'Completed' : 'Not extracted'}
          tone={extracting ? 'info' : extraction ? 'success' : 'neutral'}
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

      {document.state === 'scanned' && !document.data?.simple_plan && (
        <Button
          type="button"
          variant="outline"
          disabled={busy || extracting}
          onClick={extract}
          className="w-full"
        >
          {extracting ? (
            <LoaderCircle size={14} className="animate-spin" />
          ) : (
            <Sparkles size={14} />
          )}

          {extracting ? 'Extracting data...' : extraction ? 'Extract again' : 'Extract with AI'}
        </Button>
      )}

      {extraction && (
        <>
          <div className="workflow-extraction-meta">
            <span>
              {extraction.provider} / {extraction.model}
            </span>

            <span>{new Date(extraction.completed_at).toLocaleString()}</span>
          </div>

          {missing.length > 0 ? (
            <div className="workflow-missing-fields">
              <AlertCircle size={15} />

              <div>
                <strong>Review required</strong>

                <p>{missing.join(', ')}</p>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-2 text-xs">
              <CheckCircle2 size={14} className="text-emerald-500" />
              Required fields present
            </div>
          )}

          <div className="workflow-extraction-header">
            <strong>Extracted data</strong>

            <IconButton
              icon={copied ? CheckCircle2 : Copy}
              label="Copy extracted data"
              onClick={copyResult}
            />
          </div>

          <textarea
            aria-label="Extracted document data"
            className="workflow-extraction-output"
            rows={20}
            value={draft}
            readOnly={document.state !== 'scanned'}
            disabled={busy || saving || extracting}
            onChange={(event) => {
              setDraft(event.target.value);
              setNotice('');
            }}
          />

          <WorkflowPosting
            key={document.id}
            document={document}
            draft={draft}
            busy={busy}
            onProcessingChange={onProcessingChange}
            onUpdated={onExtracted}
          />

          {document.state === 'scanned' && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-muted-foreground">
                {changed ? 'Unsaved changes' : 'Saved'}
              </span>

              <div className="flex items-center gap-1">
                <IconButton
                  icon={Undo2}
                  label="Discard changes"
                  disabled={busy || !changed}
                  onClick={() => setDraft(review)}
                />

                <IconButton
                  icon={Save}
                  label="Save review for later"
                  disabled={busy || saving || !changed}
                  onClick={saveReview}
                />
              </div>
            </div>
          )}

          {notice && (
            <p role="status" className="text-xs text-muted-foreground">
              {notice}
            </p>
          )}
        </>
      )}
    </div>
  );
}
