import React, { useEffect, useState } from 'react';

import { ChevronLeft, ChevronRight, BookOpen } from 'lucide-react';

import { IconButton } from '@/components/common/icon-button';
import { StatusIndicator } from '@/components/common/status-indicator';
import { LoadingState } from '@/components/common/loading-state';

import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';

export default function KnowledgeReaderDialog({ version, initialPage = 1, onClose }) {
  const [pageNumber, setPageNumber] = useState(initialPage);
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;

    setLoading(true);
    setResult(null);
    setError('');

    async function loadPage() {
      try {
        const response = await window.orbit.agents.getKnowledgePage({
          version_id: version.id,
          page_number: pageNumber,
        });

        if (response.error) {
          throw new Error(response.error);
        }

        if (active) {
          setResult(response.data);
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

    void loadPage();

    return () => {
      active = false;
    };
  }, [version.id, pageNumber]);

  const document = result?.document;

  const pageCount = document?.page_count || version.page_count || 1;

  const reviewStatus = document?.review_status || version.review_status;

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="flex h-[85vh] max-h-[85vh] flex-col gap-3 sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 pr-6">
            <BookOpen size={18} />

            {document?.title || version.title}
          </DialogTitle>

          <DialogDescription>MIRA knowledge document</DialogDescription>
        </DialogHeader>

        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-md border border-border p-2">
          <StatusIndicator
            label={reviewStatus || 'Pending'}
            tone={reviewStatus === 'verified' ? 'success' : 'warning'}
          />

          <div className="flex items-center gap-2">
            <IconButton
              icon={ChevronLeft}
              label="Previous page"
              disabled={loading || pageNumber <= 1}
              onClick={() => setPageNumber((value) => value - 1)}
            />

            <span className="text-xs font-medium">
              Page {pageNumber} of {pageCount}
            </span>

            <IconButton
              icon={ChevronRight}
              label="Next page"
              disabled={loading || pageNumber >= pageCount}
              onClick={() => setPageNumber((value) => value + 1)}
            />
          </div>
        </div>

        {!['verified', 'superseded'].includes(reviewStatus) && (
          <div className="shrink-0 rounded-md border border-border bg-muted p-2 text-xs text-muted-foreground">
            This document has not been verified. Review the original official publication before
            relying on its content.
          </div>
        )}

        {reviewStatus === 'superseded' && (
          <div className="shrink-0 rounded-md border border-border bg-muted p-2 text-xs text-muted-foreground">
            Historical document version. Review its effective period before applying its provisions
            to a tax return.
          </div>
        )}

        <div className="min-h-0 flex-1 overflow-y-auto rounded-md border border-border bg-background p-4">
          {loading ? (
            <LoadingState message="Loading document page..." />
          ) : error ? (
            <div role="alert" className="text-xs text-destructive">
              {error}
            </div>
          ) : (
            <div
              dir={document?.language === 'dv' ? 'rtl' : 'ltr'}
              className="select-text whitespace-pre-wrap wrap-break-word text-sm leading-relaxed"
            >
              {result?.page?.content || 'No searchable text on this page.'}
            </div>
          )}
        </div>

        {document?.source_url && (
          <div className="shrink-0 space-y-1 text-[11px] text-muted-foreground">
            <div>Official source</div>

            <div className="select-text break-all">{document.source_url}</div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
