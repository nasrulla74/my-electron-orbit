import React, { useEffect, useState } from 'react';

import { Download, RefreshCw, FileUp } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { IconButton } from '@/components/common/icon-button';
import { DetailPanel } from '@/components/common/detail-panel';
import { StatusIndicator } from '@/components/common/status-indicator';
import { Input } from '@/components/ui/input';
import KnowledgeVersions from './KnowledgeVersions.jsx';

import { DetailSection, DetailField } from '@/components/common/detail-section';

function formatDate(value) {
  if (!value) return 'Never';

  const date = new Date(value);

  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

export default function KnowledgeSourcePanel({ source, onClose, onUpdated }) {
  const [runs, setRuns] = useState([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [revision, setRevision] = useState(0);
  const [importing, setImporting] = useState(false);
  const [documentTitle, setDocumentTitle] = useState(source.name);
  const [language, setLanguage] = useState('en');
  const [versionsRevision, setVersionsRevision] = useState(0);

  useEffect(() => {
    let active = true;

    setLoading(true);

    async function loadHistory() {
      try {
        const result = await window.orbit.agents.listKnowledgeSyncRuns({
          source_id: source.id,
        });

        if (result.error) {
          throw new Error(result.error);
        }

        if (active) {
          setRuns(result.data || []);
        }
      } catch (err) {
        if (active) setError(err.message);
      } finally {
        if (active) setLoading(false);
      }
    }

    void loadHistory();

    return () => {
      active = false;
    };
  }, [source.id, revision]);

  async function synchronize() {
    if (syncing) return;

    setSyncing(true);
    setError('');
    setMessage('');

    try {
      const result = await window.orbit.agents.syncKnowledgeSource({
        source_id: source.id,
      });

      if (result.error) {
        throw new Error(result.error);
      }

      setMessage(
        result.data.status === 'unchanged'
          ? 'Source is unchanged. No duplicate version created.'
          : 'New document version downloaded. Verification required.',
      );

      onUpdated?.();
      setVersionsRevision((value) => value + 1);
    } catch (err) {
      setError(err.message);
    } finally {
      setSyncing(false);
      setRevision((value) => value + 1);
    }
  }

  async function importPdf() {
    if (importing || syncing) return;

    setImporting(true);
    setError('');
    setMessage('');

    try {
      const result = await window.orbit.agents.importKnowledgePdf({
        source_id: source.id,
        title: documentTitle,
        language,
      });

      if (result.error) {
        throw new Error(result.error);
      }

      if (result.data.status === 'cancelled') {
        return;
      }

      setMessage(
        result.data.status === 'unchanged'
          ? 'This document version already exists.'
          : 'PDF imported successfully. Verification required.',
      );

      onUpdated?.();
      setVersionsRevision((value) => value + 1);
    } catch (err) {
      setError(err.message);
    } finally {
      setImporting(false);
    }
  }
  return (
    <DetailPanel title={source.name} description="Official MIRA knowledge source" onClose={onClose}>
      <div className="mb-3">
        <Button
          size="sm"
          variant="outline"
          disabled={syncing || importing}
          onClick={() => void synchronize()}
        >
          <Download size={14} />

          {syncing ? 'Downloading...' : 'Synchronize source'}
        </Button>
      </div>

      {message && (
        <div className="mb-3 rounded-md border border-border bg-muted p-2 text-xs">{message}</div>
      )}

      {error && (
        <div
          role="alert"
          className="mb-3 rounded-md border border-destructive p-2 text-xs text-destructive"
        >
          {error}
        </div>
      )}

      <DetailSection title="Manual document import">
        <div className="space-y-3">
          <label className="block space-y-1">
            <span className="text-xs font-medium">Document title</span>

            <Input
              value={documentTitle}
              maxLength={250}
              disabled={importing}
              onChange={(event) => setDocumentTitle(event.target.value)}
              placeholder="Enter official document title"
              className="h-8 text-xs"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-medium">Document language</span>

            <select
              value={language}
              disabled={importing}
              onChange={(event) => setLanguage(event.target.value)}
              className="h-8 w-full rounded-md border border-border bg-background px-2 text-xs text-foreground"
            >
              <option value="en">English</option>

              <option value="dv">Dhivehi</option>
            </select>
          </label>

          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={importing || syncing || !documentTitle.trim()}
            onClick={() => void importPdf()}
          >
            <FileUp size={14} />

            {importing ? 'Importing PDF...' : 'Import PDF'}
          </Button>

          <p className="text-[11px] leading-relaxed text-muted-foreground">
            Import official PDF documents downloaded from MIRA. Maximum file size: 20 MB. All
            imported documents require verification.
          </p>
        </div>
      </DetailSection>

      <DetailSection title="Source information">
        <DetailField label="Name">{source.name}</DetailField>

        <DetailField label="Category">{source.source_type}</DetailField>

        <div className="space-y-1 py-2">
          <div className="text-xs text-muted-foreground">Official URL</div>

          <div className="select-text break-all text-xs">{source.source_url}</div>
        </div>

        <DetailField label="Last checked">{formatDate(source.last_checked_at)}</DetailField>
      </DetailSection>

      <DetailSection title="Knowledge statistics">
        <DetailField label="Documents">{source.document_count}</DetailField>

        <DetailField label="Versions">{source.version_count}</DetailField>

        <DetailField label="Verified">{source.verified_count}</DetailField>

        <DetailField label="Pending review">{source.pending_count}</DetailField>
      </DetailSection>

      <DetailSection title="Document versions">
        <KnowledgeVersions
          key={source.id}
          sourceId={source.id}
          externalRevision={versionsRevision}
          onUpdated={onUpdated}
        />
      </DetailSection>
      <DetailSection title="Synchronization history">
        <div className="mb-2 flex items-center justify-between">
          <span className="text-xs text-muted-foreground">Recent downloads</span>

          <IconButton
            icon={RefreshCw}
            label="Refresh history"
            disabled={loading || syncing}
            onClick={() => setRevision((value) => value + 1)}
          />
        </div>

        {loading ? (
          <p className="text-xs text-muted-foreground">Loading history...</p>
        ) : runs.length === 0 ? (
          <p className="text-xs text-muted-foreground">No synchronization history.</p>
        ) : (
          <div className="space-y-2">
            {runs.map((run) => (
              <div key={run.id} className="space-y-2 rounded-md border border-border p-2">
                <StatusIndicator
                  label={run.status}
                  tone={
                    run.status === 'completed'
                      ? 'success'
                      : run.status === 'failed'
                        ? 'danger'
                        : 'neutral'
                  }
                />

                <div className="text-[11px] text-muted-foreground">
                  {formatDate(run.started_at)}
                </div>

                <div className="text-xs">Versions added: {run.versions_added}</div>

                {run.error_message && (
                  <div className="break-words text-xs text-destructive">{run.error_message}</div>
                )}
              </div>
            ))}
          </div>
        )}
      </DetailSection>

      <p className="mt-3 text-[11px] leading-relaxed text-muted-foreground">
        Downloaded documents require verification before they can be used for tax guidance and
        calculations.
      </p>
    </DetailPanel>
  );
}
