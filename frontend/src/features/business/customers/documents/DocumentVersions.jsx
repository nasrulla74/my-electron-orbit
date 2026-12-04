import React, { useEffect, useState } from 'react';

import { Download, FileText, Eye, History as HistoryIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';

import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';

import { documentApi } from '../document-api.js';

export default function DocumentVersions({ customerId, document, onClose }) {
  const [versions, setVersions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState(null);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const data = await documentApi.versions(customerId, document.id);

        if (!cancelled) setVersions(data);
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
  }, [customerId, document.id]);

  useEffect(() => {
    return () => {
      if (preview?.url) {
        URL.revokeObjectURL(preview.url);
      }
    };
  }, [preview]);

  async function download(version) {
    if (busy) return;

    setBusy(true);
    setError('');

    try {
      await documentApi.download(customerId, document.id, version.id);
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }

  async function openPreview(version) {
    if (busy) return;

    setBusy(true);
    setError('');

    try {
      const file = await documentApi.preview(customerId, document.id, version.id);

      const allowedTypes = ['application/pdf', 'image/jpeg', 'image/png'];

      if (!allowedTypes.includes(file.mime_type)) {
        throw new Error('Unsupported preview format.');
      }

      const binary = atob(file.content);

      const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));

      const blob = new Blob([bytes], { type: file.mime_type });

      setPreview({
        filename: file.filename,
        mimeType: file.mime_type,
        url: URL.createObjectURL(blob),
      });
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogContent className="max-h-[90vh] overflow-auto sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <HistoryIcon size={18} />
            Version history
          </DialogTitle>

          <DialogDescription>{document.title}</DialogDescription>
        </DialogHeader>

        {error && (
          <p role="alert" className="text-xs text-destructive">
            {error}
          </p>
        )}

        {loading ? (
          <p className="p-6 text-center text-xs text-muted-foreground">Loading versions...</p>
        ) : versions.length === 0 ? (
          <p className="p-6 text-center text-xs text-muted-foreground">No files uploaded.</p>
        ) : (
          <div className="overflow-auto rounded-md border">
            <table className="w-full text-left text-xs">
              <thead className="border-b bg-muted/40">
                <tr>
                  <th className="p-2">Version</th>
                  <th className="p-2">Filename</th>
                  <th className="p-2">Issue date</th>
                  <th className="p-2">Expiry date</th>
                  <th className="p-2">Size</th>
                  <th className="p-2">Actions</th>
                </tr>
              </thead>

              <tbody>
                {versions.map((version, index) => (
                  <tr key={version.id} className="border-b">
                    <td className="p-2">
                      <Badge variant="outline">V{version.version_number}</Badge>

                      {index === 0 && (
                        <Badge variant="secondary" className="ml-1">
                          Latest
                        </Badge>
                      )}
                    </td>

                    <td className="max-w-52 break-words p-2">
                      <div className="flex items-center gap-2">
                        <FileText size={14} />
                        {version.original_filename}
                      </div>
                    </td>

                    <td className="p-2">{version.issue_date || '—'}</td>

                    <td className="p-2">{version.expiry_date || '—'}</td>

                    <td className="whitespace-nowrap p-2">
                      {(version.file_size / 1024).toFixed(1)} KB
                    </td>

                    <td className="p-2">
                      <div className="flex gap-1">
                        <Button
                          size="icon"
                          variant="ghost"
                          title="Preview document"
                          aria-label="Preview document"
                          disabled={busy}
                          onClick={() => openPreview(version)}
                        >
                          <Eye size={15} />
                        </Button>

                        <Button
                          size="icon"
                          variant="ghost"
                          title="Download document"
                          aria-label="Download document"
                          disabled={busy}
                          onClick={() => download(version)}
                        >
                          <Download size={15} />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {preview && (
          <section className="space-y-2 rounded-md border p-2">
            <div className="flex items-center justify-between gap-2">
              <span className="break-all text-xs font-medium">{preview.filename}</span>

              <Button size="sm" variant="ghost" onClick={() => setPreview(null)}>
                Close preview
              </Button>
            </div>

            {preview.mimeType === 'application/pdf' ? (
              <div className="space-y-2">
                <p className="text-xs text-muted-foreground">
                  Download the PDF to view it in your trusted PDF reader.
                </p>
              </div>
            ) : (
              <img
                src={preview.url}
                alt={preview.filename}
                className="mx-auto max-h-[60vh] max-w-full object-contain"
              />
            )}
          </section>
        )}

        <div className="flex justify-end">
          <Button size="sm" variant="outline" disabled={busy} onClick={onClose}>
            Close
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
