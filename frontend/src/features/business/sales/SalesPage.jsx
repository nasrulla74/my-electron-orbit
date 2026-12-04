import React, { useEffect, useState } from 'react';

import { Plus, Search, RefreshCw } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

import { salesApi } from './sales-api.js';
import { salesStatuses } from './sales-utils.js';

import SalesTable from './SalesTable.jsx';
import SalesDialog from './SalesDialog.jsx';
import SalesDetails from './SalesDetails.jsx';
import { invoiceApi } from '../invoices/invoice-api.js';

export default function SalesPage() {
  const [orders, setOrders] = useState([]);
  const [selected, setSelected] = useState(null);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('all');
  const [refreshKey, setRefreshKey] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [message, setMessage] = useState('');

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setLoading(true);
      setError('');

      try {
        const data = await salesApi.list({
          search,
          status,
        });

        if (!cancelled) setOrders(data);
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

  async function selectOrder(order) {
    if (busy) return;

    setBusy(true);
    setError('');

    try {
      setSelected(await salesApi.get(order.id));
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }

  function saved(order) {
    setDialogOpen(false);
    setEditing(null);
    setSelected(order);
    setSearch('');
    setStatus('all');
    refresh();
  }

  async function performAction(action) {
    if (!selected || busy) return;

    if (action === 'confirm' && !window.confirm('Confirm this quotation as a sales order?')) {
      return;
    }

    if (action === 'cancel' && !window.confirm('Cancel this transaction?')) {
      return;
    }

    setBusy(true);
    setError('');

    try {
      const order = await salesApi[action](selected.id);

      setSelected(order);
      setStatus('all');
      refresh();
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }

  async function createInvoice() {
    if (!selected || busy) return;

    if (selected.status !== 'confirmed') {
      setError('Confirm the sales order first.');
      return;
    }

    if (selected.invoice) {
      setMessage('An invoice already exists for this order.');
      return;
    }

    if (!window.confirm('Create a draft invoice for this sales order?')) {
      return;
    }

    setBusy(true);
    setError('');
    setMessage('');

    try {
      const result = await invoiceApi.fromSale(selected.id);

      const updatedOrder = await salesApi.get(selected.id);

      setSelected(updatedOrder);

      setMessage(
        result.created
          ? `Draft invoice #${result.invoice.id} created successfully.`
          : 'An existing invoice is linked to this order.',
      );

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
          <h2 className="text-sm font-semibold">Quotations & Sales Orders</h2>

          <p className="text-xs text-muted-foreground">{orders.length} transactions</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search size={14} className="absolute left-2 top-1/2 -translate-y-1/2" />

            <Input
              className="h-8 w-56 pl-7 text-xs"
              placeholder="Search sales..."
              value={search}
              onChange={(event) => {
                setSelected(null);
                setSearch(event.target.value);
              }}
            />
          </div>

          <select
            className="h-8 rounded-md border bg-background px-2 text-xs"
            value={status}
            onChange={(event) => {
              setSelected(null);
              setStatus(event.target.value);
            }}
          >
            {salesStatuses.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </select>

          <Button
            size="icon"
            variant="outline"
            title="Refresh"
            disabled={loading || busy}
            onClick={refresh}
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
          </Button>

          <Button
            size="sm"
            disabled={busy || loading}
            onClick={() => {
              setEditing(null);
              setDialogOpen(true);
            }}
          >
            <Plus size={14} />
            New quotation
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
        <p className="p-8 text-center text-xs text-muted-foreground">Loading sales...</p>
      ) : (
        <div
          className={`grid min-h-0 flex-1 gap-3 ${
            selected ? 'grid-cols-[minmax(0,1fr)_360px]' : 'grid-cols-1'
          }`}
        >
          <div className="min-w-0">
            <SalesTable orders={orders} selectedId={selected?.id} onSelect={selectOrder} />
          </div>

          {selected && (
            <SalesDetails
              order={selected}
              busy={busy}
              onClose={() => setSelected(null)}
              onEdit={() => {
                setEditing(selected);
                setDialogOpen(true);
              }}
              onAction={performAction}
              onCreateInvoice={createInvoice}
            />
          )}
        </div>
      )}

      {dialogOpen && (
        <SalesDialog order={editing} onClose={() => setDialogOpen(false)} onSaved={saved} />
      )}
    </div>
  );
}
