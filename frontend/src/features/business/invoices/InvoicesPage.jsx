import React, { useEffect, useState } from 'react';

import { Plus, Search, RefreshCw } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

import { invoiceApi } from './invoice-api.js';
import { invoiceStatuses } from './invoice-utils.js';

import InvoiceTable from './InvoiceTable.jsx';
import InvoiceDetails from './InvoiceDetails.jsx';
import InvoiceDialog from './InvoiceDialog.jsx';

export default function InvoicesPage() {
  const [invoices, setInvoices] = useState([]);
  const [selected, setSelected] = useState(null);

  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('all');
  const [refreshKey, setRefreshKey] = useState(0);

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState(null);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setLoading(true);
      setError('');

      try {
        const data = await invoiceApi.list({
          search,
          status,
          invoice_type: 'invoice',
        });

        if (!cancelled) {
          setInvoices(data);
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
  }, [search, status, refreshKey]);

  function refresh() {
    setRefreshKey((value) => value + 1);
  }

  async function selectInvoice(invoice) {
    if (busy) return;

    setBusy(true);
    setError('');
    setMessage('');

    try {
      const data = await invoiceApi.get(invoice.id);

      setSelected(data);
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }

  function handleSaved(invoice) {
    setDialogOpen(false);
    setEditing(null);
    setSelected(invoice);

    setSearch('');
    setStatus('all');
    setMessage('Draft invoice saved.');

    refresh();
  }

  async function cancelInvoice() {
    if (!selected || busy) return;

    if (!window.confirm('Cancel this draft invoice?')) {
      return;
    }

    setBusy(true);
    setError('');
    setMessage('');

    try {
      const invoice = await invoiceApi.cancel(selected.id);

      setSelected(invoice);
      setStatus('all');
      setMessage('Draft invoice cancelled.');

      refresh();
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold">Customer Invoices</h2>

          <p className="text-xs text-muted-foreground">{invoices.length} invoices</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search
              size={14}
              className="absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground"
            />

            <Input
              className="h-8 w-56 pl-7 text-xs"
              placeholder="Search invoices..."
              value={search}
              disabled={busy}
              onChange={(event) => {
                setSelected(null);
                setSearch(event.target.value);
              }}
            />
          </div>

          <select
            className="h-8 rounded-md border bg-background px-2 text-xs"
            value={status}
            disabled={busy}
            onChange={(event) => {
              setSelected(null);
              setStatus(event.target.value);
            }}
          >
            {invoiceStatuses.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </select>

          <Button
            size="icon"
            variant="outline"
            title="Refresh invoices"
            aria-label="Refresh invoices"
            disabled={loading || busy}
            onClick={refresh}
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
          </Button>

          <Button
            size="sm"
            disabled={loading || busy}
            onClick={() => {
              setEditing(null);
              setDialogOpen(true);
            }}
          >
            <Plus size={14} />
            New invoice
          </Button>
        </div>
      </div>

      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}

      {message && (
        <p role="status" className="rounded-md border bg-muted/30 p-2 text-xs">
          {message}
        </p>
      )}

      {loading ? (
        <p className="p-8 text-center text-xs text-muted-foreground">Loading invoices...</p>
      ) : (
        <div
          className={`grid min-h-0 flex-1 gap-3 ${
            selected ? 'grid-cols-[minmax(0,1fr)_360px]' : 'grid-cols-1'
          }`}
        >
          <div className="min-w-0">
            <InvoiceTable invoices={invoices} selectedId={selected?.id} onSelect={selectInvoice} />
          </div>

          {selected && (
            <InvoiceDetails
              invoice={selected}
              busy={busy}
              onClose={() => setSelected(null)}
              onEdit={() => {
                setEditing(selected);
                setDialogOpen(true);
              }}
              onCancel={cancelInvoice}
            />
          )}
        </div>
      )}

      {dialogOpen && (
        <InvoiceDialog
          invoice={editing}
          onClose={() => setDialogOpen(false)}
          onSaved={handleSaved}
        />
      )}
    </div>
  );
}
