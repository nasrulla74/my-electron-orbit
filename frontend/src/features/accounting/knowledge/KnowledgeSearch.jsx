import React, { useState } from 'react';

import { Search, BookOpen, FileText } from 'lucide-react';

import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/common/empty-state';
import { LoadingState } from '@/components/common/loading-state';
import { StatusIndicator } from '@/components/common/status-indicator';

import KnowledgeReaderDialog from './KnowledgeReaderDialog.jsx';

export default function KnowledgeSearch() {
  const [query, setQuery] = useState('');
  const [includePending, setIncludePending] = useState(false);

  const [results, setResults] = useState([]);
  const [searched, setSearched] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [reader, setReader] = useState(null);

  const [dateMode, setDateMode] = useState('all');

  const [taxYear, setTaxYear] = useState(String(new Date().getFullYear()));

  const [asOfDate, setAsOfDate] = useState('');

  const validDateFilter =
    dateMode === 'all' ||
    (dateMode === 'year' &&
      /^\d{4}$/.test(taxYear) &&
      Number(taxYear) >= 2020 &&
      Number(taxYear) <= 2100) ||
    (dateMode === 'date' && Boolean(asOfDate));

  function clearResults() {
    setResults([]);
    setSearched(false);
    setError('');
  }

  function changeDateMode(value) {
    setDateMode(value);

    if (value !== 'all') {
      setIncludePending(false);
    }

    clearResults();
  }

  async function search(event) {
    event.preventDefault();

    if (loading || query.trim().length < 2 || !validDateFilter) {
      return;
    }

    setLoading(true);
    setError('');
    setResults([]);
    setSearched(false);

    try {
      const response = await window.orbit.agents.searchKnowledge({
        query: query.trim(),
        include_pending: dateMode === 'all' && includePending,
        tax_year: dateMode === 'year' ? taxYear : null,
        as_of_date: dateMode === 'date' ? asOfDate : null,
      });

      if (response.error) {
        throw new Error(response.error);
      }

      setResults(response.data || []);
      setSearched(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  function openDocument(result) {
    setReader({
      id: result.version_id,
      title: result.title,
      review_status: result.review_status,
      page: result.page_from || 1,
    });
  }

  return (
    <div className="w-full min-w-0 max-w-full space-y-3 p-3">
      <form onSubmit={search} className="space-y-3 rounded-md border border-border bg-card p-3">
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
          <Input
            value={query}
            maxLength={300}
            disabled={loading}
            style={{ width: '100%', marginTop: 0 }}
            onChange={(event) => {
              setQuery(event.target.value);
              setSearched(false);
              setResults([]);
            }}
            placeholder="Search legislation, tax rules, forms and circulars..."
            aria-label="Search MIRA knowledge"
            className="h-8 min-w-0 flex-1 text-xs"
          />

          <Button
            type="submit"
            size="sm"
            disabled={loading || query.trim().length < 2 || !validDateFilter}
            className="shrink-0"
          >
            <Search size={14} />
            Search
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-muted-foreground">Effective period</span>

          <select
            aria-label="Effective period filter"
            value={dateMode}
            disabled={loading}
            onChange={(event) => changeDateMode(event.target.value)}
            className="h-8 rounded-md border border-border bg-background px-2 text-xs"
          >
            <option value="all">All dates</option>
            <option value="year">Tax year</option>
            <option value="date">Specific date</option>
          </select>

          {dateMode === 'year' && (
            <input
              type="number"
              aria-label="Tax year"
              min={2020}
              max={2100}
              value={taxYear}
              disabled={loading}
              style={{
                width: 100,
                margin: 0,
              }}
              onChange={(event) => {
                setTaxYear(event.target.value);
                clearResults();
              }}
              className="h-8 rounded-md border border-border bg-background px-2 text-xs"
            />
          )}

          {dateMode === 'date' && (
            <input
              type="date"
              aria-label="Effective date"
              value={asOfDate}
              disabled={loading}
              style={{
                width: 150,
                margin: 0,
              }}
              onChange={(event) => {
                setAsOfDate(event.target.value);
                clearResults();
              }}
              className="h-8 rounded-md border border-border bg-background px-2 text-xs"
            />
          )}
        </div>

        {dateMode !== 'all' && (
          <p className="text-[11px] text-muted-foreground">
            Only verified documents with established effective periods are included. Matching
            documents still require review for taxpayer-specific applicability.
          </p>
        )}
        <div className="flex items-center gap-2">
          <input
            id="include-pending-documents"
            type="checkbox"
            style={{
              width: 14,
              height: 14,
              flexShrink: 0,
              margin: 0,
              padding: 0,
            }}
            checked={includePending}
            disabled={loading || dateMode !== 'all'}
            onChange={(event) => {
              setIncludePending(event.target.checked);
              setSearched(false);
              setResults([]);
            }}
          />

          <label htmlFor="include-pending-documents" className="text-xs text-muted-foreground">
            Include documents pending verification
          </label>
        </div>

        {includePending && (
          <div className="rounded-md border border-border bg-muted p-2 text-xs text-muted-foreground">
            Pending documents are included for review only. Their contents should not be treated as
            verified tax guidance.
          </div>
        )}
      </form>

      {error && (
        <div
          role="alert"
          className="rounded-md border border-destructive p-2 text-xs text-destructive"
        >
          {error}
        </div>
      )}

      {loading ? (
        <LoadingState message="Searching MIRA knowledge..." />
      ) : error ? null : !searched ? (
        <EmptyState
          icon={Search}
          title="Search MIRA knowledge"
          description="Search extracted legislation, tax guides, forms and circulars."
        />
      ) : results.length === 0 ? (
        <EmptyState
          icon={FileText}
          title="No matching documents"
          description="Try another search term or include pending documents."
        />
      ) : (
        <div className="space-y-2">
          <div className="text-xs text-muted-foreground">
            {results.length} matching sections
            {results.length === 50 ? ' (result limit reached)' : ''}
          </div>

          {results.map((result) => (
            <article
              key={result.section_id}
              className="min-w-0 max-w-full space-y-3 rounded-md border border-border bg-card p-3"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm font-medium">{result.title}</div>

                  <div className="mt-1 text-[11px] text-muted-foreground">
                    {result.document_type}
                    {' · '}
                    Page {result.page_from}
                    {' · '}
                    {result.language === 'dv' ? 'Dhivehi' : 'English'}
                  </div>

                  {result.section_reference && (
                    <div className="mt-1 text-xs">{result.section_reference}</div>
                  )}
                </div>

                <StatusIndicator
                  label={
                    result.review_status === 'superseded'
                      ? 'Historical version'
                      : result.review_status
                  }
                  tone={
                    result.review_status === 'verified'
                      ? 'success'
                      : result.review_status === 'superseded'
                        ? 'info'
                        : 'warning'
                  }
                />
              </div>

              <div
                dir={result.language === 'dv' ? 'rtl' : 'ltr'}
                className="whitespace-pre-wrap wrap-break-word rounded-md bg-muted p-3 text-xs leading-relaxed"
              >
                {result.excerpt}

                {result.review_status === 'superseded' && (
                  <div className="rounded-md border border-border bg-muted p-2 text-xs text-muted-foreground">
                    This document has been superseded. It is included for historical reference based
                    on the selected effective period.
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-[11px] text-muted-foreground">
                  Effective: {result.effective_from || 'Not established'}
                  {' — '}
                  {result.effective_to_open
                    ? 'Open-ended'
                    : result.effective_to || 'End date not established'}
                </div>

                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => openDocument(result)}
                >
                  <BookOpen size={14} />
                  Read page
                </Button>
              </div>
            </article>
          ))}
        </div>
      )}

      {reader && (
        <KnowledgeReaderDialog
          key={`${reader.id}:${reader.page}`}
          version={reader}
          initialPage={reader.page}
          onClose={() => setReader(null)}
        />
      )}
    </div>
  );
}
