import React, { useEffect, useRef, useState } from 'react';
import { Plus, RefreshCw } from 'lucide-react';

import { PageHeader } from '@/components/common/page-header';
import { IconButton } from '@/components/common/icon-button';

import WorkflowImportHistoryTable from './WorkflowImportHistoryTable.jsx';
import './workflows.css';

const empty = () => ({ name: '', origin: '', database: '', login: '', secret: '' });
async function request(method, input = {}) {
  const result = await window.orbit.invoices[method](input);
  if (result.error) throw new Error(result.error);
  return result.data;
}

export default function ManualImportPage() {
  const [connections, setConnections] = useState([]);
  const [connection, setConnection] = useState('');
  const [credentials, setCredentials] = useState(empty);
  const [companies, setCompanies] = useState([]);
  const [company, setCompany] = useState('');
  const [kind, setKind] = useState('out_invoice');
  const [history, setHistory] = useState([]);
  const [job, setJob] = useState(null);
  const [mode, setMode] = useState('image');
  const [pasted, setPasted] = useState('');
  const [attach, setAttach] = useState(false);
  const [hasImage, setHasImage] = useState(false);
  const [needed, setNeeded] = useState([]);
  const [text, setText] = useState('');
  const [image, setImage] = useState('');
  const [raw, setRaw] = useState('');
  const [post, setPost] = useState(false);
  const [pay, setPay] = useState(false);
  const [plan, setPlan] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const live = useRef(false);
  const selected = useRef('');
  const locked = job && !['scanned', 'draft'].includes(job.state);
  const summary = plan?.summary;
  useEffect(() => {
    live.current = true;
    void Promise.all([request('connections'), request('history')])
      .then(([rows, runs]) => {
        if (live.current) {
          setConnections(rows);
          setHistory(runs);
          if (rows.length === 1) setConnection(rows[0].id);
        }
      })
      .catch((err) => {
        if (live.current) setError(err.message);
      });
    return () => {
      live.current = false;
    };
  }, []);
  useEffect(() => {
    let stale = false;
    setCompanies([]);
    setPlan(null);
    if (connection)
      void request('options', { connection })
        .then((value) => {
          if (stale) return;
          setCompanies(value.companies);
          setCompany((previous) =>
            value.companies.some((row) => String(row.id) === previous)
              ? previous
              : value.companies.length === 1
                ? String(value.companies[0].id)
                : '',
          );
        })
        .catch((err) => {
          if (!stale) setError(err.message);
        });
    return () => {
      stale = true;
    };
  }, [connection]);
  function change(setter, value) {
    setter(value);
    setPlan(null);
  }
  function clearImport() {
    selected.current = '';
    setJob(null);
    setText('');
    setImage('');
    setRaw('');
    setPasted('');
    setAttach(false);
    setHasImage(false);
    setNeeded([]);
    setPlan(null);
    setError('');
    setPost(false);
    setPay(false);
  }
  async function show(row, documentKind = row.data.input?.kind || row.data.source_kind || kind) {
    selected.current = row.id;
    setJob(row);
    setPlan(null);
    setPost(false);
    setPay(false);
    if (row.data.input) {
      setConnection(row.data.input.connection);
      setCompany(String(row.data.input.company));
      setKind(row.data.input.kind);
    }
    setKind(documentKind);
    const source = await request('source', { id: row.id, kind: documentKind });
    if (live.current && selected.current === row.id) {
      setImage(source.image);
      setRaw(source.raw);
      setText(source.review_text);
      setHasImage(source.has_image);
      setAttach(source.attach_image);
      setNeeded(source.missing || []);
      setMode(source.source_type === 'text' ? 'text' : 'image');
      setPasted(source.raw);
    }
  }
  async function act(method, input, receive) {
    setBusy(true);
    setError('');
    try {
      const value = await request(method, input);
      if (!live.current) return;
      await receive?.(value);
      const runs = await request('history');
      if (live.current) setHistory(runs);
    } catch (err) {
      if (live.current) {
        setError(err.message);
        setPlan(null);
        if (selected.current)
          try {
            setJob(await request('get', { id: selected.current }));
            setHistory(await request('history'));
          } catch {
            /* Preserve the operation error. */
          }
      }
    } finally {
      if (live.current) setBusy(false);
    }
  }
  async function upload(file) {
    if (!file || busy) return;
    if (file.size > 15 * 1024 * 1024 || !['image/png', 'image/jpeg'].includes(file.type)) {
      setError('Choose a PNG/JPEG image under 15 MiB.');
      return;
    }
    setBusy(true);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      await act('scan', { filename: file.name, bytes, kind }, show);
    } catch (err) {
      if (live.current) {
        setError(err.message);
        setBusy(false);
      }
    }
  }
  useEffect(() => {
    if (mode !== 'image') return;
    function pasteImage(event) {
      if (
        event.defaultPrevented ||
        event.target?.closest?.('input, textarea, [contenteditable]:not([contenteditable="false"])')
      )
        return;
      const files = Array.from(event.clipboardData?.files || []).filter((file) =>
        file.type.startsWith('image/'),
      );
      if (!files.length) return;
      event.preventDefault();
      if (busy) return;
      if (files.length !== 1) {
        setError('Paste one image at a time.');
        return;
      }
      void upload(files[0]);
    }
    document.addEventListener('paste', pasteImage);
    return () => document.removeEventListener('paste', pasteImage);
  });
  function deleteImport(row) {
    if (busy || row.state === 'working') return;

    const confirmed = window.confirm(
      `Delete local import "${row.filename}" and its source image?

Odoo invoices, payments and attachments will remain intact.`,
    );

    if (!confirmed) return;

    void act(
      'remove',
      {
        id: row.id,
        confirmed: true,
      },
      () => {
        if (selected.current === row.id) {
          clearImport();
        }
      },
    );
  }

  return (
    <section className="invoice-import">
      <div className="invoice-page-header">
        <PageHeader
          title="Manual import"
          description="Process documents without a saved workflow."
          actions={
            <>
              <IconButton
                icon={RefreshCw}
                label="Refresh import history"
                disabled={busy}
                onClick={() => void act('history', {}, setHistory)}
              />

              <IconButton
                icon={Plus}
                label="New import"
                variant="outline"
                disabled={busy}
                onClick={clearImport}
              />
            </>
          }
        />
      </div>

      <WorkflowImportHistoryTable
        history={history}
        selectedId={job?.id}
        busy={busy}
        onSelect={(row) => void act('get', { id: row.id }, show)}
        onDelete={deleteImport}
      />
      <div className="invoice-main">
        <h3>Image or text → review → create</h3>
        <p>Local OCR or pasted text · Odoo 18 / 19 / 20</p>
        {error && (
          <p className="invoice-error" role="alert">
            {error}
          </p>
        )}
        <fieldset disabled={busy || (job && job.state !== 'scanned')}>
          <details>
            <summary>Saved Odoo connections</summary>
            <div className="invoice-grid">
              {['name', 'origin', 'database', 'login', 'secret'].map((key) => (
                <label key={key}>
                  {key === 'secret' ? 'Password / API key' : key}
                  <input
                    aria-label={'Connection ' + key}
                    type={key === 'secret' ? 'password' : 'text'}
                    autoComplete={key === 'secret' ? 'new-password' : 'off'}
                    value={credentials[key]}
                    onChange={(event) =>
                      setCredentials((previous) => ({ ...previous, [key]: event.target.value }))
                    }
                  />
                </label>
              ))}
            </div>
            <div className="invoice-actions">
              <button onClick={() => setCredentials(empty())}>New connection</button>
              <button
                disabled={!connection}
                onClick={() =>
                  setCredentials({
                    ...connections.find((row) => row.id === connection),
                    secret: '',
                  })
                }
              >
                Edit selected
              </button>
              <button
                onClick={() =>
                  act('saveConnection', credentials, (rows) => {
                    const row = credentials.id
                      ? rows.find((item) => item.id === credentials.id)
                      : rows.find((item) => !connections.some((old) => old.id === item.id));
                    setConnections(rows);
                    setConnection(row.id);
                    setCredentials({ ...row, secret: '' });
                    setPlan(null);
                  })
                }
              >
                Test and save connection
              </button>
            </div>
          </details>
          <div className="invoice-grid">
            <label>
              Connection
              <select
                aria-label="Odoo connection"
                value={connection}
                onChange={(event) => {
                  change(setConnection, event.target.value);
                  setCompany('');
                }}
              >
                <option value="">Choose connection</option>
                {connections.map((row) => (
                  <option key={row.id} value={row.id}>
                    {row.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Company
              <select
                aria-label="Company"
                value={company}
                onChange={(event) => change(setCompany, event.target.value)}
              >
                <option value="">Choose company</option>
                {companies.map((row) => (
                  <option key={row.id} value={row.id}>
                    {row.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Document type
              <select
                aria-label="Document type"
                value={kind}
                onChange={(event) => {
                  const value = event.target.value;
                  change(setKind, value);
                  if (job?.state === 'scanned' && !plan)
                    void act('get', { id: job.id }, (row) => show(row, value));
                }}
              >
                <option value="out_invoice">Customer invoice</option>
                <option value="in_invoice">Vendor bill</option>
              </select>
            </label>
          </div>
        </fieldset>
        <div className="invoice-actions">
          <button disabled={busy} onClick={() => setMode('image')}>
            Image
          </button>
          <button disabled={busy} onClick={() => setMode('text')}>
            Paste text
          </button>
        </div>
        {mode === 'text' && (
          <fieldset disabled={busy}>
            <label>
              Invoice text
              <textarea
                aria-label="Pasted invoice text"
                rows={12}
                value={pasted}
                onChange={(event) => setPasted(event.target.value)}
                placeholder="Paste invoice text here. An image is optional."
              />
            </label>
            <button
              disabled={pasted.trim().length < 10}
              onClick={() => act('textSource', { text: pasted, kind }, show)}
            >
              Use pasted text
            </button>
          </fieldset>
        )}
        {mode === 'image' && (
          <label
            className="invoice-drop"
            tabIndex={0}
            aria-label="Paste or upload invoice image"
            onDragOver={(event) => event.preventDefault()}
            onDrop={(event) => {
              event.preventDefault();
              if (event.dataTransfer.files.length === 1) void upload(event.dataTransfer.files[0]);
              else setError('Drop one image at a time.');
            }}
          >
            {busy
              ? 'Working…'
              : 'Paste an invoice image with Ctrl+V (Mac: ⌘V), drop it here, or choose a PNG/JPEG'}
            <input
              aria-label="Invoice image"
              disabled={busy}
              type="file"
              accept="image/png,image/jpeg"
              onChange={(event) => {
                void upload(event.target.files[0]);
                event.target.value = '';
              }}
            />
          </label>
        )}
        {job && (
          <>
            <p>
              <strong>{job.filename}</strong> · {job.state} · {job.step}
            </p>
            {job.error && <p className="invoice-error">{job.error}</p>}
            {['failed', 'uncertain'].includes(job.state) &&
              job.step === 'ir.attachment.create' &&
              job.data.invoice_id && (
                <button
                  disabled={busy}
                  onClick={() => act('recoverAttachment', { id: job.id, confirmed: true }, show)}
                >
                  Recover existing draft (retry attachment only)
                </button>
              )}
            <details>
              <summary>Original source and optional image</summary>
              {image && <img className="invoice-image" src={image} alt="Invoice source" />}
              <pre>{raw}</pre>
            </details>
            {!locked && (
              <fieldset disabled={busy}>
                {needed.length > 0 && (
                  <p className="invoice-error">Fill these required values: {needed.join(', ')}.</p>
                )}
                <label>
                  Review text
                  <textarea
                    aria-label="Invoice review text"
                    rows={23}
                    value={text}
                    onChange={(event) => {
                      change(setText, event.target.value);
                      setNeeded([]);
                    }}
                  />
                </label>
                <p>
                  Check each value against the image. Fill blank fields. Use ISO dates (YYYY-MM-DD),
                  account codes, and Taxes: none or exact tax names separated by semicolons. Repeat
                  the Product block for more lines. Verify any year inferred from the invoice
                  reference.
                </p>
                <label>
                  <input
                    aria-label="Attach source image"
                    type="checkbox"
                    checked={attach}
                    disabled={!hasImage || job.state !== 'scanned'}
                    onChange={(event) => change(setAttach, event.target.checked)}
                  />
                  Attach source image to Odoo (optional)
                </label>
                {!hasImage && <p>Text-only imports need no image or OCR installation.</p>}
                <label>
                  <input
                    aria-label="Post invoice"
                    type="checkbox"
                    checked={post}
                    onChange={(event) => {
                      change(setPost, event.target.checked);
                      if (!event.target.checked) setPay(false);
                    }}
                  />
                  Post invoice after creation
                </label>
                <label>
                  <input
                    aria-label="Record payment"
                    type="checkbox"
                    checked={pay}
                    onChange={(event) => {
                      change(setPay, event.target.checked);
                      if (event.target.checked) setPost(true);
                    }}
                  />
                  Record payment (defaults: Bank, Manual Payment, invoice date and invoice amount;
                  text values override)
                </label>
                <button
                  disabled={!connection || !company || (job.state === 'draft' && !post)}
                  onClick={() =>
                    act(
                      'prepare',
                      {
                        id: job.id,
                        connection,
                        company,
                        kind,
                        review_text: text,
                        attach_image: attach,
                        post,
                        record_payment: pay,
                      },
                      setPlan,
                    )
                  }
                >
                  Review matches
                </button>
              </fieldset>
            )}
            {summary && (
              <div className="invoice-result">
                <strong>
                  {summary.company} · {kind === 'in_invoice' ? 'Vendor bill' : 'Customer invoice'} ·{' '}
                  {summary.currency} {summary.total}
                </strong>
                <p>
                  {summary.date} · Reference: {summary.reference || 'none'} ·{' '}
                  {summary.existing_invoice
                    ? 'Existing draft #' + summary.existing_invoice
                    : 'Journal: ' + summary.journal}
                </p>
                {summary.contact && (
                  <p>
                    {summary.contact}
                    {summary.new_contact ? ' — create new contact' : ' — reuse existing contact'}
                  </p>
                )}
                {summary.lines.map((line, index) => (
                  <div key={index}>
                    <strong>
                      {line.product}
                      {line.new_product
                        ? ' — create new service product'
                        : ' — reuse existing product'}
                    </strong>
                    <p>
                      {line.description ? line.description + ' · ' : ''}
                      {line.quantity} × {line.price} · {line.account} · Taxes: {line.taxes}
                    </p>
                  </div>
                ))}
                {!summary.existing_invoice && (
                  <p>Image attachment: {summary.attach_image ? 'include source image' : 'none'}</p>
                )}
                {summary.payment && (
                  <p>
                    Payment: {summary.payment.amount} {summary.currency} · {summary.payment.date} ·{' '}
                    {summary.payment.journal} · {summary.payment.method}
                  </p>
                )}
                <button
                  disabled={busy}
                  onClick={() =>
                    act('commit', { id: job.id, token: plan.token, confirmed: true }, show)
                  }
                >
                  {job.state === 'draft'
                    ? 'Confirm posting'
                    : plan.post
                      ? 'Confirm create and post'
                      : 'Confirm create draft'}
                  {plan.payment.record_payment ? ' and record payment' : ''}
                </button>
              </div>
            )}
            {job.data.invoice_id && (
              <div className="invoice-result">
                <strong>
                  Odoo #{job.data.invoice_id} · {job.data.invoice?.name}
                </strong>
                <p>
                  {job.data.invoice?.currency_id?.[1]} · Total: {job.data.invoice?.amount_total} ·
                  Due: {job.data.invoice?.amount_residual} · Payment:{' '}
                  {job.data.invoice?.payment_state}
                </p>
                <button disabled={busy} onClick={() => act('refresh', { id: job.id }, show)}>
                  Refresh Odoo status
                </button>
              </div>
            )}
            {['failed', 'uncertain', 'working'].includes(job.state) && (
              <p className="invoice-error">
                Inspect the confirmed Odoo records before submitting this document again. Automatic
                retries are disabled.
              </p>
            )}
          </>
        )}
      </div>
    </section>
  );
}
