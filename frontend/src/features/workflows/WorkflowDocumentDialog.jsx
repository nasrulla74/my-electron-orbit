import React, { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';

import { IconButton } from '@/components/common/icon-button';
import { Button } from '@/components/ui/button';
import { DetailSection, DetailField } from '@/components/common/detail-section';

import WorkflowExtraction from './WorkflowExtraction.jsx';

export default function WorkflowDocumentDialog({
  document,
  busy,
  onClose,
  onProcessingChange,
  onUpdated,
}) {
  const dialogRef = useRef(null);
  const [dirty, setDirty] = useState(false);

  const snapshot = (() => {
    try {
      return JSON.parse(document.workflow_snapshot);
    } catch {
      return {};
    }
  })();

  useEffect(() => {
    const dialog = dialogRef.current;

    dialog.showModal();

    return () => {
      if (dialog.open) dialog.close();
    };
  }, []);

  function close() {
    if (busy) return;

    if (dirty && !window.confirm('Discard unsaved review changes?')) {
      return;
    }

    onClose();
  }

  return (
    <dialog
      ref={dialogRef}
      className="workflow-editor-dialog workflow-document-dialog"
      aria-labelledby="workflow-document-title"
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
    >
      <div className="workflow-dialog-header">
        <div className="min-w-0">
          <h2 id="workflow-document-title">Document review</h2>

          <span className="block truncate text-xs text-muted-foreground">{document.filename}</span>
        </div>

        <IconButton icon={X} label="Close document" disabled={busy} onClick={close} />
      </div>

      <div className="workflow-dialog-content">
        <div className="workflow-document-layout">
          <div className="min-w-0 space-y-3">
            <DetailSection title="Import information">
              <DetailField label="Workflow">{snapshot.name}</DetailField>

              <DetailField label="Company">{snapshot.company_name}</DetailField>

              <DetailField label="Journal">{snapshot.journal_name}</DetailField>

              <DetailField label="AI model">{snapshot.ai_model}</DetailField>

              <DetailField label="Status">{document.state}</DetailField>

              <DetailField label="Imported">
                {new Date(document.created_at).toLocaleString()}
              </DetailField>
            </DetailSection>

            <DetailSection title="Original document text">
              <textarea
                className="workflow-extraction-output"
                aria-label="Original document text"
                rows={20}
                value={document.data?.raw || ''}
                readOnly
              />
            </DetailSection>
          </div>

          <div className="min-w-0">
            <WorkflowExtraction
              key={document.id}
              document={document}
              busy={busy}
              onDirtyChange={setDirty}
              onProcessingChange={onProcessingChange}
              onExtracted={onUpdated}
            />
          </div>
        </div>
      </div>

      <div className="workflow-dialog-footer">
        <span className="mr-auto text-xs text-muted-foreground">
          {dirty ? 'Unsaved review changes' : 'Saved'}
        </span>

        <Button type="button" variant="outline" disabled={busy} onClick={close}>
          Close
        </Button>
      </div>
    </dialog>
  );
}
