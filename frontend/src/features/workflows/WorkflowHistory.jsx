import React, { useEffect, useState } from 'react';
import { History, RefreshCw } from 'lucide-react';

import { IconButton } from '@/components/common/icon-button';
import { StatusIndicator } from '@/components/common/status-indicator';
import { EmptyState } from '@/components/common/empty-state';
import { LoadingState } from '@/components/common/loading-state';
import WorkflowDocumentDialog from './WorkflowDocumentDialog.jsx';

const statuses = {
  scanned: ['Pending review', 'info'],
  draft: ['Odoo draft', 'warning'],
  working: ['Processing', 'info'],
  posted: ['Posted', 'success'],
  failed: ['Failed', 'danger'],
  uncertain: ['Needs attention', 'warning'],
};

export default function WorkflowHistory({ workflowId, parentBusy, onProcessingChange }) {
  const [selectedDocument, setSelectedDocument] = useState(null);
  const [opening, setOpening] = useState(false);
  const [records, setRecords] = useState([]);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    let active = true;

    setBusy(true);
    setError('');

    window.orbit.invoices
      .workflowHistory({
        id: workflowId,
      })
      .then((result) => {
        if (result.error) {
          throw new Error(result.error);
        }

        if (active) setRecords(result.data);
      })
      .catch((err) => {
        if (active) setError(err.message);
      })
      .finally(() => {
        if (active) setBusy(false);
      });

    return () => {
      active = false;
    };
  }, [workflowId, refresh]);

  async function openDocument(row) {
    if (opening || parentBusy) return;

    setOpening(true);
    setError('');

    try {
      const result = await window.orbit.invoices.get({
        id: row.id,
      });

      if (result.error) {
        throw new Error(result.error);
      }

      if (result.data.workflow_id !== workflowId) {
        throw new Error('This document belongs to another workflow.');
      }

      setSelectedDocument(result.data);
    } catch (err) {
      setError(err.message);
    } finally {
      setOpening(false);
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-xs text-muted-foreground">{records.length} imports</span>

        <IconButton
          icon={RefreshCw}
          label="Refresh history"
          disabled={busy}
          onClick={() => setRefresh((value) => value + 1)}
        />
      </div>

      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}

      {busy ? (
        <LoadingState message="Loading history..." />
      ) : records.length === 0 ? (
        <EmptyState
          icon={History}
          title="No imports yet"
          description="Documents processed using this workflow will appear here."
        />
      ) : (
        <div className="divide-y divide-border rounded-md border border-border">
          {records.map((row) => {
            const [label, tone] = statuses[row.state] || [row.state, 'neutral'];

            return (
              <button
                key={row.id}
                type="button"
                className="workflow-history-record"
                disabled={opening || parentBusy}
                title="Open document review"
                onClick={() => void openDocument(row)}
              >
                <div className="wrap-break-word text-xs font-medium">{row.filename}</div>

                <div className="flex items-center justify-between gap-2">
                  <StatusIndicator label={label} tone={tone} />

                  <span className="text-[10px] text-muted-foreground">
                    {new Date(row.created_at).toLocaleString()}
                  </span>
                </div>
              </button>
            );
            {
              row.step && <div className="text-[11px] text-muted-foreground">{row.step}</div>;
            }
          })}
        </div>
      )}

      {selectedDocument && (
        <WorkflowDocumentDialog
          key={selectedDocument.id}
          document={selectedDocument}
          busy={parentBusy}
          onClose={() => {
            setSelectedDocument(null);
            setRefresh((value) => value + 1);
          }}
          onProcessingChange={onProcessingChange}
          onUpdated={(row) => {
            setSelectedDocument(row);
            setRefresh((value) => value + 1);
          }}
        />
      )}
    </div>
  );
}
