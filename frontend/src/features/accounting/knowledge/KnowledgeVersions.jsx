import React, { useEffect, useState } from 'react';

import {
  FileText,
  RefreshCw,
  ScanText,
  BookOpen,
  ShieldCheck,
  History as HistoryIcon,
  CalendarDays,
  Archive,
} from 'lucide-react';

import { Button } from '@/components/ui/button';
import { IconButton } from '@/components/common/icon-button';
import { StatusIndicator } from '@/components/common/status-indicator';
import { LoadingState } from '@/components/common/loading-state';
import { EmptyState } from '@/components/common/empty-state';
import KnowledgeReaderDialog from './KnowledgeReaderDialog.jsx';
import KnowledgeReviewDialog from './KnowledgeReviewDialog.jsx';
import KnowledgeVersionDetails from './KnowledgeVersionDetails.jsx';
import KnowledgeLifecycleDialog from './KnowledgeLifecycleDialog.jsx';

function extractionTone(status) {
  switch (status) {
    case 'completed':
      return 'success';

    case 'partial':
      return 'warning';

    case 'failed':
      return 'danger';

    default:
      return 'neutral';
  }
}

export default function KnowledgeVersions({ sourceId, externalRevision, onUpdated }) {
  const [versions, setVersions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [processingId, setProcessingId] = useState(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [revision, setRevision] = useState(0);
  const [reader, setReader] = useState(null);
  const [review, setReview] = useState(null);
  const [versionDetails, setVersionDetails] = useState(null);
  const [lifecycle, setLifecycle] = useState(null);

  useEffect(() => {
    let active = true;

    async function loadVersions() {
      setLoading(true);

      try {
        const result = await window.orbit.agents.listKnowledgeVersions({
          source_id: sourceId,
        });

        if (result.error) {
          throw new Error(result.error);
        }

        if (active) {
          setVersions(result.data || []);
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

    void loadVersions();

    return () => {
      active = false;
    };
  }, [sourceId, revision, externalRevision]);

  async function extract(version) {
    if (processingId) return;

    setProcessingId(version.id);
    setError('');
    setMessage('');

    try {
      const result = await window.orbit.agents.extractKnowledgeVersion({
        version_id: version.id,
      });

      if (result.error) {
        throw new Error(result.error);
      }

      setMessage(
        result.data.requires_ocr
          ? 'Text extracted. Some pages require OCR.'
          : `Text extracted from ${result.data.page_count} pages.`,
      );
    } catch (err) {
      setError(err.message);
    } finally {
      setProcessingId(null);
      setRevision((value) => value + 1);
    }
  }

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between">
        <span className="text-xs text-muted-foreground">{versions.length} document versions</span>

        <IconButton
          icon={RefreshCw}
          label="Refresh document versions"
          disabled={loading || Boolean(processingId)}
          onClick={() => {
            setError('');
            setRevision((value) => value + 1);
          }}
        />
      </div>

      {message && (
        <div className="rounded-md border border-border bg-muted p-2 text-xs">{message}</div>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-md border border-destructive p-2 text-xs text-destructive"
        >
          {error}
        </div>
      )}

      {loading ? (
        <LoadingState message="Loading document versions..." />
      ) : versions.length === 0 ? (
        <EmptyState
          icon={FileText}
          title="No documents"
          description="Synchronize the source or import an official PDF."
        />
      ) : (
        <div className="space-y-2">
          {versions.map((version) => (
            <div key={version.id} className="space-y-3 rounded-md border border-border p-3">
              <div className="flex items-start gap-2">
                <FileText size={17} className="shrink-0 text-muted-foreground" />

                <div className="min-w-0 flex-1">
                  <div className="text-xs font-medium">{version.title}</div>

                  <div className="mt-1 break-all text-[11px] text-muted-foreground">
                    {version.original_filename || version.content_type}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs">
                <div>
                  <div className="text-muted-foreground">Language</div>

                  <div className="mt-1">{version.language === 'dv' ? 'Dhivehi' : 'English'}</div>
                </div>

                <div>
                  <div className="text-muted-foreground">Pages</div>

                  <div className="mt-1">{version.page_count || '—'}</div>
                </div>

                <div>
                  <div className="text-muted-foreground">Extraction</div>

                  <div className="mt-1">
                    <StatusIndicator
                      label={version.extraction_status}
                      tone={extractionTone(version.extraction_status)}
                    />
                  </div>
                </div>

                <div>
                  <div className="text-muted-foreground">Review</div>

                  <div className="mt-1">
                    <StatusIndicator
                      label={version.review_status}
                      tone={version.review_status === 'verified' ? 'success' : 'neutral'}
                    />
                  </div>
                </div>
              </div>

              {version.extraction_error && (
                <p className="wwrap-break-word text-xs text-destructive">
                  {version.extraction_error}
                </p>
              )}

              {['completed', 'partial'].includes(version.extraction_status) && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={Boolean(processingId)}
                  onClick={() => setReader(version)}
                >
                  <BookOpen size={14} />
                  Read document
                </Button>
              )}

              {version.content_type === 'application/pdf' &&
                version.review_status === 'pending' && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={Boolean(processingId)}
                    onClick={() => void extract(version)}
                  >
                    <ScanText size={14} />

                    {processingId === version.id
                      ? 'Extracting...'
                      : version.extraction_status === 'completed'
                        ? 'Extract again'
                        : 'Extract text'}
                  </Button>
                )}

              {version.review_status === 'pending' && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={Boolean(processingId)}
                  onClick={() => setReview(version)}
                >
                  <ShieldCheck size={14} />
                  Review document
                </Button>
              )}

              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={Boolean(processingId)}
                onClick={() => setVersionDetails(version)}
              >
                <HistoryIcon size={14} />
                Document details
              </Button>

              {version.review_status === 'verified' && (
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={Boolean(processingId)}
                    onClick={() =>
                      setLifecycle({
                        version,
                        mode: 'effective-period',
                      })
                    }
                  >
                    <CalendarDays size={14} />
                    Edit effective period
                  </Button>

                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={Boolean(processingId)}
                    onClick={() =>
                      setLifecycle({
                        version,
                        mode: 'supersede',
                      })
                    }
                  >
                    <Archive size={14} />
                    Supersede version
                  </Button>
                </div>
              )}

              <div className="text-[11px] text-muted-foreground">
                Imported: {new Date(version.retrieved_at).toLocaleString()}
              </div>
            </div>
          ))}
        </div>
      )}
      {reader && (
        <KnowledgeReaderDialog key={reader.id} version={reader} onClose={() => setReader(null)} />
      )}
      {review && (
        <KnowledgeReviewDialog
          key={review.id}
          version={review}
          onClose={() => setReview(null)}
          onSaved={() => {
            setReview(null);
            setRevision((value) => value + 1);
            onUpdated?.();
          }}
        />
      )}
      {versionDetails && (
        <KnowledgeVersionDetails
          key={versionDetails.id}
          version={versionDetails}
          onClose={() => setVersionDetails(null)}
        />
      )}

      {lifecycle && (
        <KnowledgeLifecycleDialog
          key={`${lifecycle.version.id}:${lifecycle.mode}`}
          version={lifecycle.version}
          versions={versions}
          mode={lifecycle.mode}
          onClose={() => setLifecycle(null)}
          onSaved={() => {
            setLifecycle(null);
            setRevision((value) => value + 1);
            onUpdated?.();
          }}
        />
      )}
    </section>
  );
}
