import React, { useEffect, useState } from 'react';

import {
  Plus,
  FileText,
  Upload,
  Pencil,
  Archive,
  ArchiveRestore,
  RefreshCw,
  Search,
  History as HistoryIcon,
  FilePlus,
} from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import DocumentVersions from './DocumentVersions.jsx';
import DocumentRenewalDialog from './DocumentRenewalDialog.jsx';
import { documentApi } from '../document-api.js';
import DocumentDialog from './DocumentDialog.jsx';

import { documentCategories, categoryLabel } from './document-definitions.js';

export default function CustomerDocuments({ customerId }) {
  const [documents, setDocuments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('all');
  const [status, setStatus] = useState('active');
  const [refreshKey, setRefreshKey] = useState(0);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [historyDocument, setHistoryDocument] = useState(null);
  const [renewalDocument, setRenewalDocument] = useState(null);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setLoading(true);
      setError('');

      try {
        const data = await documentApi.list(customerId, {
          search,
          category,
          status,
        });

        if (!cancelled) {
          setDocuments(data);
        }
      } catch (error) {
        if (!cancelled) setError(error.message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    load();

    return () => {
      cancelled = true;
    };
  }, [customerId, search, category, status, refreshKey]);

  function refresh() {
    setRefreshKey((value) => value + 1);
  }

  function openNew() {
    setEditing(null);
    setDialogOpen(true);
  }

  function openEdit(document) {
    setEditing(document);
    setDialogOpen(true);
  }

  function handleSaved() {
    setDialogOpen(false);
    setEditing(null);
    setMessage('Document details saved.');
    refresh();
  }

  async function upload(document) {
    if (busy || loading) return;

    setBusy(true);
    setError('');
    setMessage('');

    try {
      const result = await documentApi.upload(customerId, document.id);

      if (!result.canceled) {
        setMessage(`Version ${result.version.version_number} uploaded successfully.`);

        refresh();
      }
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }

  async function changeStatus(document) {
    if (busy || loading) return;

    const archived = document.status === 'archived';

    if (!archived && !window.confirm(`Archive "${document.title}"?`)) {
      return;
    }

    setBusy(true);
    setError('');
    setMessage('');

    try {
      if (archived) {
        await documentApi.restore(customerId, document.id);
      } else {
        await documentApi.archive(customerId, document.id);
      }

      setMessage(archived ? 'Document restored.' : 'Document archived.');

      refresh();
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      {/* Header */}

      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="text-xs font-semibold">Customer documents</h3>

          <p className="text-xs text-muted-foreground">{documents.length} documents</p>
        </div>

        <div className="flex gap-1">
          <Button
            size="icon"
            variant="outline"
            title="Refresh documents"
            aria-label="Refresh documents"
            disabled={loading || busy}
            onClick={refresh}
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
          </Button>

          <Button size="sm" disabled={busy || loading} onClick={openNew}>
            <Plus size={14} />
            Add
          </Button>
        </div>
      </div>

      {/* Search and filters */}

      <div className="space-y-2">
        <div className="relative">
          <Search
            size={14}
            className="absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground"
          />

          <Input
            className="h-8 pl-7 text-xs"
            placeholder="Search documents..."
            value={search}
            disabled={busy}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>

        <div className="grid grid-cols-2 gap-2">
          <select
            aria-label="Document category"
            className="h-8 min-w-0 rounded-md border bg-background px-2 text-xs"
            value={category}
            disabled={busy}
            onChange={(event) => setCategory(event.target.value)}
          >
            <option value="all">All categories</option>

            {documentCategories.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </select>

          <select
            aria-label="Document status"
            className="h-8 rounded-md border bg-background px-2 text-xs"
            value={status}
            disabled={busy}
            onChange={(event) => setStatus(event.target.value)}
          >
            <option value="active">Active</option>
            <option value="archived">Archived</option>
            <option value="all">All statuses</option>
          </select>
        </div>
      </div>

      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}

      {message && (
        <p role="status" className="text-xs text-muted-foreground">
          {message}
        </p>
      )}

      {/* Document records */}

      {loading ? (
        <p className="py-6 text-center text-xs text-muted-foreground">Loading documents...</p>
      ) : documents.length === 0 ? (
        <div className="rounded-md border border-dashed p-6 text-center">
          <FileText size={25} className="mx-auto mb-2 text-muted-foreground" />

          <p className="text-xs text-muted-foreground">No documents found.</p>
        </div>
      ) : (
        documents.map((document) => (
          <div key={document.id} className="space-y-3 rounded-md border bg-card p-3">
            <div className="flex items-start gap-2">
              <div className="rounded-md border bg-muted p-2">
                <FileText size={18} />
              </div>

              <div className="min-w-0 flex-1">
                <h4 className="break-words text-xs font-semibold">{document.title}</h4>

                <p className="mt-1 text-xs text-muted-foreground">
                  {categoryLabel(document.category)}
                </p>

                <div className="mt-2 flex flex-wrap gap-1">
                  <Badge variant="outline" className="capitalize">
                    {document.status}
                  </Badge>

                  <Badge variant="secondary">{document.version_count || 0} versions</Badge>
                </div>
              </div>
            </div>

            <div className="space-y-1 text-xs">
              {[
                ['Reference', document.reference_number],
                ['Authority', document.issuing_authority],
                ['Issued', document.issue_date],
                ['Expires', document.expiry_date],
              ].map(([label, value]) => (
                <div key={label} className="flex justify-between gap-2">
                  <span className="text-muted-foreground">{label}</span>

                  <span className="break-all text-right">{value || '—'}</span>
                </div>
              ))}
            </div>

            {document.notes && (
              <p className="whitespace-pre-wrap break-words text-xs text-muted-foreground">
                {document.notes}
              </p>
            )}

            <div className="flex justify-end gap-1 border-t pt-2">
              {document.status === 'active' && (
                <Button
                  size="icon"
                  variant="ghost"
                  title="Upload document version"
                  aria-label="Upload document version"
                  disabled={busy}
                  onClick={() => upload(document)}
                >
                  <Upload size={15} />
                </Button>
              )}

              <Button
                size="icon"
                variant="ghost"
                title="Edit document"
                aria-label="Edit document"
                disabled={busy}
                onClick={() => openEdit(document)}
              >
                <Pencil size={14} />
              </Button>

              <Button
                size="icon"
                variant="ghost"
                title={document.status === 'archived' ? 'Restore document' : 'Archive document'}
                aria-label={
                  document.status === 'archived' ? 'Restore document' : 'Archive document'
                }
                disabled={busy}
                onClick={() => changeStatus(document)}
              >
                {document.status === 'archived' ? (
                  <ArchiveRestore size={14} />
                ) : (
                  <Archive size={14} />
                )}
              </Button>

              <Button
                size="icon"
                variant="ghost"
                title="Version history"
                aria-label="Version history"
                disabled={busy}
                onClick={() => setHistoryDocument(document)}
              >
                <HistoryIcon size={15} />
              </Button>

              {document.status === 'active' && document.version_count > 0 && (
                <Button
                  size="icon"
                  variant="ghost"
                  title="Renew document"
                  aria-label="Renew document"
                  disabled={busy}
                  onClick={() => setRenewalDocument(document)}
                >
                  <HistoryIcon size={15} />
                </Button>
              )}
            </div>
          </div>
        ))
      )}

      {dialogOpen && (
        <DocumentDialog
          customerId={customerId}
          document={editing}
          onClose={() => setDialogOpen(false)}
          onSaved={handleSaved}
        />
      )}

      {historyDocument && (
        <DocumentVersions
          customerId={customerId}
          document={historyDocument}
          onClose={() => setHistoryDocument(null)}
        />
      )}

      {renewalDocument && (
        <DocumentRenewalDialog
          customerId={customerId}
          document={renewalDocument}
          onClose={() => setRenewalDocument(null)}
          onSaved={(version) => {
            setRenewalDocument(null);

            setMessage(`Document renewed. Version ${version.version_number} saved.`);

            refresh();
          }}
        />
      )}
    </div>
  );
}
