import React, { useEffect, useState } from 'react';
import { Plus, RefreshCw, Search } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

import CustomerTable from './CustomerTable.jsx';
import CustomerSummary from './CustomerSummary.jsx';
import { customerApi } from './customer-api.js';
import CustomerDialog from './CustomerDialog.jsx';

export default function CustomersPage() {
  const [customers, setCustomers] = useState([]);
  const [selected, setSelected] = useState(null);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('active');
  const [refreshKey, setRefreshKey] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState(null);
  const [statusChanging, setStatusChanging] = useState(false);

  useEffect(() => {
    let cancelled = false;

    async function loadCustomers() {
      setLoading(true);
      setError('');

      try {
        const data = await customerApi.list({
          search,
          status,
        });

        if (cancelled) return;

        setCustomers(data);

        setSelected((previous) =>
          previous ? data.find((item) => item.id === previous.id) || null : null,
        );
      } catch (error) {
        if (!cancelled) {
          setError(error.message);
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    loadCustomers();

    return () => {
      cancelled = true;
    };
  }, [search, status, refreshKey]);

  function openNewCustomer() {
    setEditingCustomer(null);
    setDialogOpen(true);
  }

  function openEditCustomer(customer) {
    setEditingCustomer(customer);
    setDialogOpen(true);
  }

  function handleCustomerSaved(customer) {
    setDialogOpen(false);
    setEditingCustomer(null);
    setSelected(customer);
    setSearch('');
    setStatus(customer.status);
    setRefreshKey((value) => value + 1);
  }

  async function handleStatusChange(nextStatus) {
    if (!selected || statusChanging) return;

    setStatusChanging(true);
    setError('');

    try {
      const updated = await customerApi.changeStatus(selected.id, nextStatus);

      setSelected(updated);
      setStatus(updated.status);
      setRefreshKey((value) => value + 1);
    } catch (error) {
      setError(error.message);
    } finally {
      setStatusChanging(false);
    }
  }
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold">Customers</h2>

          <p className="text-xs text-muted-foreground">{customers.length} customers</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search
              size={14}
              className="absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground"
            />

            <Input
              className="h-8 w-56 pl-7 text-xs"
              placeholder="Search customers..."
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>

          <select
            className="h-8 rounded-md border bg-background px-2 text-xs"
            value={status}
            onChange={(event) => setStatus(event.target.value)}
          >
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
            <option value="archived">Archived</option>
            <option value="all">All customers</option>
          </select>

          <Button
            size="icon"
            variant="outline"
            title="Refresh customers"
            disabled={loading}
            onClick={() => setRefreshKey((value) => value + 1)}
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
          </Button>

          <Button size="sm" title="New customer" onClick={openNewCustomer}>
            <Plus size={14} />
            New customer
          </Button>
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-md border p-3 text-xs text-destructive">
          {error}
        </div>
      )}

      {loading ? (
        <div className="p-8 text-center text-xs text-muted-foreground">Loading customers...</div>
      ) : (
        <div
          className={`grid min-h-0 flex-1 gap-3 ${
            selected ? 'grid-cols-[minmax(0,1fr)_360px]' : 'grid-cols-1'
          }`}
        >
          <div className="min-w-0">
            <CustomerTable customers={customers} selectedId={selected?.id} onSelect={setSelected} />
          </div>

          {selected && (
            <CustomerSummary
              key={selected.id}
              customer={selected}
              onClose={() => setSelected(null)}
              onEdit={() => openEditCustomer(selected)}
              onStatusChange={handleStatusChange}
              busy={statusChanging}
            />
          )}
        </div>
      )}

      {dialogOpen && (
        <CustomerDialog
          customer={editingCustomer}
          onClose={() => setDialogOpen(false)}
          onSaved={handleCustomerSaved}
        />
      )}
    </div>
  );
}
