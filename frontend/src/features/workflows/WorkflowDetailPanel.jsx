import React, { useState } from 'react';
import { Pencil, Copy, Archive, ArchiveRestore, Play, Settings2, History } from 'lucide-react';

import { IconButton } from '@/components/common/icon-button';
import { DetailPanel } from '@/components/common/detail-panel';
import { DetailSection, DetailField } from '@/components/common/detail-section';
import WorkflowHistory from './WorkflowHistory.jsx';
import { StatusIndicator } from '@/components/common/status-indicator';
import WorkflowRunner from './WorkflowRunner.jsx';

export default function WorkflowDetailPanel({
  workflow,
  onClose,
  onEdit,
  onDuplicate,
  onArchive,
  busy,
  onProcessingChange,
  onProcessed,
}) {
  const [tab, setTab] = useState('run');

  const tabs = [
    { id: 'run', label: 'Run', icon: Play },
    { id: 'configuration', label: 'Configuration', icon: Settings2 },
    { id: 'history', label: 'History', icon: History },
  ];
  return (
    <DetailPanel title={workflow.name} description="Accounting workflow" onClose={onClose}>
      actions=
      {
        <>
          <IconButton
            icon={Pencil}
            label="Edit workflow"
            disabled={busy}
            onClick={() => onEdit(workflow)}
          />

          <IconButton
            icon={Copy}
            label="Duplicate workflow"
            disabled={busy}
            onClick={() => onDuplicate(workflow)}
          />

          <IconButton
            icon={workflow.archived ? ArchiveRestore : Archive}
            label={workflow.archived ? 'Restore workflow' : 'Archive workflow'}
            disabled={busy}
            onClick={() => onArchive(workflow)}
          />
        </>
      }
      <div className="workflow-detail-tabs">
        {tabs.map(({ id, label, icon: Icon }) => (
          <button key={id} type="button" aria-pressed={tab === id} onClick={() => setTab(id)}>
            <Icon size={14} />
            {label}
          </button>
        ))}
      </div>
      {tab === 'run' && (
        <WorkflowRunner
          workflow={workflow}
          busy={busy}
          onProcessingChange={onProcessingChange}
          onProcessed={onProcessed}
        />
      )}
      {tab === 'history' && (
        <WorkflowHistory
          key={workflow.id}
          workflowId={workflow.id}
          parentBusy={busy}
          onProcessingChange={onProcessingChange}
        />
      )}
      {tab === 'configuration' && (
        <>
          <DetailSection title="General information">
            <DetailField label="Name">{workflow.name}</DetailField>

            <DetailField label="Status">
              <StatusIndicator
                label={workflow.archived ? 'Archived' : 'Active'}
                tone={workflow.archived ? 'neutral' : 'success'}
              />
            </DetailField>

            <DetailField label="Imports">{workflow.import_count ?? 0}</DetailField>
          </DetailSection>
          <DetailSection title="Odoo configuration">
            <DetailField label="Connection">{workflow.connection_name}</DetailField>

            <DetailField label="Company">{workflow.company_name}</DetailField>

            <DetailField label="Journal">{workflow.journal_name}</DetailField>

            <DetailField label="Document type">
              {workflow.document_type === 'in_invoice' ? 'Vendor bill' : 'Customer invoice'}
            </DetailField>
          </DetailSection>
          <DetailSection title="AI configuration">
            <DetailField label="Provider">{workflow.ai_provider}</DetailField>

            <DetailField label="Model">{workflow.ai_model}</DetailField>
          </DetailSection>
          <DetailSection title="Extraction prompt">
            <div className="whitespace-pre-wrap wrap-break-word rounded-md border border-border bg-muted p-2 text-xs">
              {workflow.prompt}
            </div>
          </DetailSection>
          <DetailSection title="Output format">
            <div className="whitespace-pre-wrap wrap-break-word rounded-md border border-border bg-muted p-2 font-mono text-xs">
              {workflow.output_format}
            </div>
          </DetailSection>
        </>
      )}
    </DetailPanel>
  );
}
