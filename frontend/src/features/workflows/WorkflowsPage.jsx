import React, { useEffect, useState } from 'react';
import { RefreshCw, FileInput, ArrowLeft, Plus } from 'lucide-react';

import { PageHeader } from '@/components/common/page-header';
import { IconButton } from '@/components/common/icon-button';
import { SplitView } from '@/components/common/split-view';
import { LoadingState } from '@/components/common/loading-state';

import WorkflowDirectory from './WorkflowDirectory.jsx';
import WorkflowDetailPanel from './WorkflowDetailPanel.jsx';
import ManualImportPage from './ManualImportPage.jsx';
import WorkflowEditorDialog from './WorkflowEditorDialog.jsx';

import './workflows.css';

export default function WorkflowsPage() {
  const [workflows, setWorkflows] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [manualOpen, setManualOpen] = useState(false);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [editor, setEditor] = useState(null);

  const selected = workflows.find((row) => row.id === selectedId);

  async function reload() {
    setBusy(true);
    setError('');

    try {
      const result = await window.orbit.invoices.listWorkflows({});

      if (result.error) {
        throw new Error(result.error);
      }

      setWorkflows(result.data);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    void reload();
  }, []);

  if (manualOpen) {
    return (
      <div className="space-y-2">
        <div className="flex items-center gap-2">
          <IconButton
            icon={ArrowLeft}
            label="Back to workflows"
            onClick={() => {
              if (window.confirm('Return to workflows? Unsaved inputs may be lost.')) {
                setManualOpen(false);
                void reload();
              }
            }}
          />

          <span className="text-xs text-muted-foreground">Back to workflows</span>
        </div>

        <ManualImportPage />
      </div>
    );
  }

  function duplicateWorkflow(workflow) {
    setEditor({
      name: `${workflow.name} (Copy)`,
      description: workflow.description,
      connection_id: workflow.connection_id,
      company_id: workflow.company_id,
      journal_id: workflow.journal_id,
      document_type: workflow.document_type,
      ai_provider: workflow.ai_provider,
      ai_model: workflow.ai_model,
      prompt: workflow.prompt,
      output_format: workflow.output_format,
    });
  }

  async function archiveWorkflow(workflow) {
    if (busy) return;

    const archived = !workflow.archived;

    const confirmed = window.confirm(
      archived
        ? `Archive "${workflow.name}"? Import history will be preserved.`
        : `Restore "${workflow.name}"?`,
    );

    if (!confirmed) return;

    setBusy(true);
    setError('');

    try {
      const result = await window.orbit.invoices.archiveWorkflow({
        id: workflow.id,
        revision: workflow.revision,
        archived,
      });

      if (result.error) {
        throw new Error(result.error);
      }

      setSelectedId(null);

      await reload();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="workflow-workspace">
      <PageHeader
        title="Workflows"
        description="Configure and execute reusable processing workflows."
        actions={
          <>
            <IconButton
              icon={Plus}
              label="New workflow"
              variant="outline"
              disabled={busy}
              onClick={() => setEditor({})}
            />
            <IconButton
              icon={FileInput}
              label="Manual import and existing history"
              disabled={busy}
              onClick={() => setManualOpen(true)}
            />

            <IconButton
              icon={RefreshCw}
              label="Refresh workflows"
              disabled={busy}
              onClick={() => void reload()}
            />
          </>
        }
      />

      {error && (
        <div
          role="alert"
          className="rounded-md border border-destructive p-2 text-xs text-destructive"
        >
          {error}
        </div>
      )}

      {busy && workflows.length === 0 ? (
        <LoadingState message="Loading workflows..." />
      ) : (
        <SplitView
          details={
            selected ? (
              <WorkflowDetailPanel
                key={selected.id}
                workflow={selected}
                busy={busy}
                onClose={() => setSelectedId(null)}
                onEdit={setEditor}
                onDuplicate={duplicateWorkflow}
                onArchive={archiveWorkflow}
                onProcessingChange={setBusy}
                onProcessed={reload}
              />
            ) : undefined
          }
        >
          <WorkflowDirectory
            workflows={workflows}
            selectedId={selectedId}
            onSelect={(row) => setSelectedId(row.id)}
            busy={busy}
          />
        </SplitView>
      )}

      {editor && (
        <WorkflowEditorDialog
          workflow={editor}
          onClose={() => setEditor(null)}
          onSaved={(row) => {
            setEditor(null);
            setSelectedId(row.id);
            void reload();
          }}
        />
      )}
    </div>
  );
}
