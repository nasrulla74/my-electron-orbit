import React, { useRef, useState } from 'react';
import { ImagePlus, FileText, Upload, X, Play, LoaderCircle, CheckCircle2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { IconButton } from '@/components/common/icon-button';
import WorkflowExtraction from './WorkflowExtraction.jsx';

export default function WorkflowRunner({ workflow, busy, onProcessingChange, onProcessed }) {
  const [mode, setMode] = useState('image');
  const [file, setFile] = useState(null);
  const [text, setText] = useState('');
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);

  const fileInput = useRef(null);
  const running = useRef(false);

  function selectFile(value) {
    if (!value || busy || running.current) return;

    setError('');

    if (!['image/png', 'image/jpeg'].includes(value.type)) {
      setError('Choose a PNG or JPEG image.');
      return;
    }

    if (value.size > 15 * 1024 * 1024) {
      setError('Image must be under 15 MB.');
      return;
    }

    setResult(null);
    setFile(value);

    void processDocument({
      sourceMode: 'image',
      sourceFile: value,
    });
  }

  function pasteImage(event) {
    if (busy || running.current) return;

    const images = Array.from(event.clipboardData?.files || []).filter((item) =>
      item.type.startsWith('image/'),
    );

    if (!images.length) return;

    event.preventDefault();

    if (images.length !== 1) {
      setError('Paste one image at a time.');
      return;
    }

    selectFile(images[0]);
  }

  async function processDocument({ sourceMode = mode, sourceFile = file, sourceText = text } = {}) {
    if (running.current || busy || workflow.archived) {
      return;
    }

    if (sourceMode === 'image' && !sourceFile) return;

    if (sourceMode === 'text' && sourceText.trim().length < 10) {
      setError('Enter at least 10 characters.');
      return;
    }

    running.current = true;
    setProcessing(true);
    onProcessingChange?.(true);

    setError('');
    setResult(null);

    let savedDocument = null;

    try {
      const context = {
        workflow_id: workflow.id,
        workflow_revision: workflow.revision,
        kind: workflow.document_type,
      };

      let response;

      if (sourceMode === 'image') {
        const bytes = new Uint8Array(await sourceFile.arrayBuffer());

        response = await window.orbit.invoices.scan({
          ...context,
          filename: sourceFile.name,
          bytes,
        });
      } else {
        response = await window.orbit.invoices.textSource({
          ...context,
          text: sourceText,
        });
      }

      if (response.error) {
        throw new Error(response.error);
      }

      // Preserve source record even if AI extraction fails.

      savedDocument = response.data;

      setResult(savedDocument);
      setFile(null);
      setText('');

      // Automatically extract using the saved workflow.

      const extracted = await window.orbit.invoices.extractWorkflow({
        id: savedDocument.id,
        confirmed: true,
      });

      if (extracted.error) {
        throw new Error(extracted.error);
      }

      savedDocument = extracted.data;

      setResult(savedDocument);
    } catch (err) {
      setError(err.message);

      if (savedDocument) {
        setResult(savedDocument);
      }
    } finally {
      try {
        if (savedDocument) {
          await onProcessed?.(savedDocument);
        }
      } finally {
        running.current = false;
        setProcessing(false);
        onProcessingChange?.(false);
      }
    }
  }

  if (workflow.archived) {
    return (
      <div className="rounded-md border border-border p-3 text-xs text-muted-foreground">
        Restore this workflow before running it.
      </div>
    );
  }

  const canProcess = !busy && !processing && (mode === 'image' ? !!file : text.trim().length >= 10);

  return (
    <div className="workflow-runner">
      <div className="workflow-run-summary">
        <div className="font-medium">
          {workflow.document_type === 'in_invoice' ? 'Vendor bill' : 'Customer invoice'}
        </div>
        <div className="font-medium">{workflow.journal_name}</div>

        <div className="text-muted-foreground">{workflow.company_name}</div>

        <div className="text-muted-foreground">
          {workflow.ai_provider} / {workflow.ai_model}
        </div>
      </div>

      <div className="workflow-source-tabs">
        <button
          type="button"
          disabled={busy || processing}
          aria-pressed={mode === 'image'}
          onClick={() => setMode('image')}
        >
          <ImagePlus size={14} />
          Image
        </button>

        <button
          type="button"
          disabled={busy || processing}
          aria-pressed={mode === 'text'}
          onClick={() => setMode('text')}
        >
          <FileText size={14} />
          Paste text
        </button>
      </div>

      {mode === 'image' && (
        <>
          <div
            className="workflow-dropzone"
            tabIndex={0}
            onPaste={pasteImage}
            onDragOver={(event) => event.preventDefault()}
            onDrop={(event) => {
              event.preventDefault();

              if (event.dataTransfer.files.length !== 1) {
                setError('Drop one image at a time.');
                return;
              }

              selectFile(event.dataTransfer.files[0]);
            }}
          >
            <ImagePlus size={28} className="text-muted-foreground" />

            <strong>Upload document</strong>

            <span>Drop an image or press Ctrl+V here</span>

            <span>PNG / JPEG · Maximum 15 MB</span>

            <span className="text-muted-foreground">
              Images are processed automatically. Extracted text is sent to {workflow.ai_provider}.
            </span>

            <input
              ref={fileInput}
              type="file"
              accept="image/png,image/jpeg"
              className="hidden"
              onChange={(event) => {
                selectFile(event.target.files[0]);

                event.target.value = '';
              }}
            />

            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy || processing}
              onClick={() => fileInput.current?.click()}
            >
              <Upload size={14} />
              Choose image
            </Button>
          </div>

          {file && (
            <div className="workflow-selected-file">
              <ImagePlus size={16} />

              <div className="min-w-0 flex-1">
                <div className="truncate font-medium">{file.name}</div>

                <div className="text-[11px] text-muted-foreground">
                  {(file.size / 1024).toFixed(1)} KB
                </div>
              </div>

              <IconButton
                icon={X}
                label="Remove image"
                disabled={busy || processing}
                onClick={() => setFile(null)}
              />
            </div>
          )}
        </>
      )}

      {mode === 'text' && (
        <label className="workflow-text-input">
          Document text
          <textarea
            rows={14}
            maxLength={100000}
            disabled={busy || processing}
            value={text}
            placeholder="Paste invoice, vendor bill or document text..."
            onChange={(event) => setText(event.target.value)}
          />
        </label>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-md border border-destructive p-2 text-xs text-destructive"
        >
          {error}
        </div>
      )}

      {(mode === 'text' || processing) && (
        <Button
          type="button"
          disabled={!canProcess || processing}
          onClick={() => void processDocument()}
          className="w-full"
        >
          {processing ? <LoaderCircle size={14} className="animate-spin" /> : <Play size={14} />}

          {processing ? 'Extracting document...' : 'Extract document'}
        </Button>
      )}

      {result && (
        <div className="workflow-run-result">
          <div className="flex items-center gap-2">
            <CheckCircle2 size={16} className="text-emerald-500" />

            <p className="text-muted-foreground">
              {result.data?.workflow_extraction
                ? 'Extraction completed. Review and correct the values below.'
                : 'Source saved. Retry AI extraction if required.'}
            </p>
          </div>

          <p>{result.filename}</p>

          <p className="text-muted-foreground">AI extraction will be enabled in Step 6.6.</p>
        </div>
      )}

      {result && (
        <WorkflowExtraction
          key={result.id}
          document={result}
          busy={busy}
          onProcessingChange={onProcessingChange}
          onExtracted={setResult}
        />
      )}
    </div>
  );
}
