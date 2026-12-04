import React, { useEffect, useState } from 'react';
import { History as HistoryIcon } from 'lucide-react';

import { StatusIndicator } from '@/components/common/status-indicator';
import { LoadingState } from '@/components/common/loading-state';

import { DetailSection, DetailField } from '@/components/common/detail-section';

import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';

function formatTimestamp(value) {
  return value ? new Date(value).toLocaleString() : '—';
}

export default function KnowledgeVersionDetails({ version, onClose }) {
  const [reviews, setReviews] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;

    async function loadReviews() {
      try {
        const result = await window.orbit.agents.listKnowledgeReviews({
          version_id: version.id,
        });

        if (result.error) {
          throw new Error(result.error);
        }

        if (active) {
          setReviews(result.data || []);
        }
      } catch (err) {
        if (active) setError(err.message);
      } finally {
        if (active) setLoading(false);
      }
    }

    void loadReviews();

    return () => {
      active = false;
    };
  }, [version.id]);

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <HistoryIcon size={17} />
            Document information
          </DialogTitle>

          <DialogDescription>{version.title}</DialogDescription>
        </DialogHeader>

        <DetailSection title="Legal reference">
          <DetailField label="Reference">
            {version.reference_number || 'Not established'}
          </DetailField>

          <DetailField label="Version">{version.version_label || '—'}</DetailField>

          <DetailField label="Language">
            {version.language === 'dv' ? 'Dhivehi' : 'English'}
          </DetailField>

          <DetailField label="Publication date">
            {version.published_date || 'Not established'}
          </DetailField>

          <DetailField label="Consolidation date">{version.consolidated_date || '—'}</DetailField>

          <DetailField label="Effective from">
            {version.effective_from || 'Not established'}
          </DetailField>

          <DetailField label="Effective to">
            {version.effective_to_open ? 'Open-ended' : version.effective_to || 'Not established'}
          </DetailField>
        </DetailSection>

        <DetailSection title="Document processing">
          <DetailField label="Acquisition">
            {version.acquisition_method === 'manual' ? 'Manual import' : 'Online synchronization'}
          </DetailField>

          <DetailField label="Filename">{version.original_filename || '—'}</DetailField>

          <DetailField label="Pages">{version.page_count || '—'}</DetailField>

          <DetailField label="Extraction">{version.extraction_status}</DetailField>

          <DetailField label="Imported">{formatTimestamp(version.retrieved_at)}</DetailField>

          <DetailField label="Extracted">{formatTimestamp(version.extracted_at)}</DetailField>
        </DetailSection>

        <DetailSection title="Verification">
          <DetailField label="Status">
            <StatusIndicator
              label={version.review_status}
              tone={
                version.review_status === 'verified'
                  ? 'success'
                  : version.review_status === 'rejected'
                    ? 'danger'
                    : 'neutral'
              }
            />
          </DetailField>

          {version.review_status === 'superseded' && (
            <DetailSection title="Document lifecycle">
              <DetailField label="Superseded at">
                {formatTimestamp(version.superseded_at)}
              </DetailField>

              <DetailField label="Replacement version">
                {version.superseded_by_version_id || '—'}
              </DetailField>
            </DetailSection>
          )}

          <DetailField label="Verified at">{formatTimestamp(version.verified_at)}</DetailField>

          <DetailField label="Reviewer ID">{version.verified_by || '—'}</DetailField>
        </DetailSection>

        <DetailSection title="Verification history">
          {loading ? (
            <LoadingState message="Loading review history..." />
          ) : error ? (
            <div role="alert" className="text-xs text-destructive">
              {error}
            </div>
          ) : reviews.length === 0 ? (
            <p className="text-xs text-muted-foreground">No review history.</p>
          ) : (
            <div className="space-y-2">
              {reviews.map((review) => (
                <div key={review.id} className="space-y-2 rounded-md border border-border p-3">
                  <div className="flex justify-between gap-2">
                    <StatusIndicator
                      label={review.decision}
                      tone={
                        review.decision === 'verified'
                          ? 'success'
                          : review.decision === 'rejected'
                            ? 'danger'
                            : 'neutral'
                      }
                    />

                    <span className="text-[11px] text-muted-foreground">
                      {formatTimestamp(review.created_at)}
                    </span>
                  </div>

                  <div className="whitespace-pre-wrap wtap-break-word text-xs leading-relaxed">
                    {review.notes}
                  </div>

                  <div className="text-[11px] text-muted-foreground">
                    Reviewer ID: {review.user_id}
                  </div>
                </div>
              ))}
            </div>
          )}
        </DetailSection>

        <DetailSection title="Document integrity">
          <div className="text-xs text-muted-foreground">SHA-256 fingerprint</div>

          <div className="mt-2 select-text break-all rounded-md border border-border bg-muted p-2 font-mono text-[11px]">
            {version.content_hash}
          </div>
        </DetailSection>
      </DialogContent>
    </Dialog>
  );
}
