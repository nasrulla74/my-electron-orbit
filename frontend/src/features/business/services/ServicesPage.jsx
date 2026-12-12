import React, { useEffect, useState } from 'react';

import { Plus, RefreshCw, Search, FolderTree } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

import { serviceApi, categoryApi } from './service-api.js';

import ServiceTable from './ServiceTable.jsx';
import ServiceDialog from './ServiceDialog.jsx';
import ServiceDetails from './ServiceDetails.jsx';
import CategoryManager from './CategoryManager.jsx';

export default function ServicesPage() {
  const [services, setServices] = useState([]);
  const [categories, setCategories] = useState([]);
  const [selected, setSelected] = useState(null);

  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('active');
  const [itemType, setItemType] = useState('all');
  const [categoryId, setCategoryId] = useState('');

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [categoryOpen, setCategoryOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setLoading(true);
      setError('');

      try {
        const [items, categoryList] = await Promise.all([
          serviceApi.list({
            search,
            status,
            item_type: itemType,
            category_id: categoryId || undefined,
          }),

          categoryApi.list({ status: 'all' }),
        ]);

        if (cancelled) return;

        setServices(items);
        setCategories(categoryList);

        setSelected((previous) =>
          previous ? items.find((item) => item.id === previous.id) || null : null,
        );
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
  }, [search, status, itemType, categoryId, refreshKey]);

  function refresh() {
    setRefreshKey((previous) => previous + 1);
  }

  function handleSaved(service) {
    setDialogOpen(false);
    setEditing(null);
    setSelected(service);

    setSearch('');
    setItemType('all');
    setCategoryId('');
    setStatus(service.status);

    refresh();
  }

  async function changeStatus(nextStatus) {
    if (!selected || busy) return;

    setBusy(true);
    setError('');

    try {
      const result = await serviceApi.changeStatus(selected.id, nextStatus);

      setSelected(result);
      setStatus(nextStatus);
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
          <h2 className="text-sm font-semibold">Products & Services</h2>

          <p className="text-xs text-muted-foreground">{services.length} items</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search
              size={14}
              className="absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground"
            />

            <Input
              className="h-8 w-48 pl-7 text-xs"
              placeholder="Search catalogue..."
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>

          <select
            className="h-8 rounded-md border bg-background px-2 text-xs"
            value={itemType}
            onChange={(event) => setItemType(event.target.value)}
          >
            <option value="all">All types</option>
            <option value="service">Services</option>
            <option value="product">Products</option>
          </select>

          <select
            className="h-8 rounded-md border bg-background px-2 text-xs"
            value={categoryId}
            onChange={(event) => setCategoryId(event.target.value)}
          >
            <option value="">All categories</option>

            {categories.map((category) => (
              <option key={category.id} value={category.id}>
                {category.name}
              </option>
            ))}
          </select>

          <select
            className="h-8 rounded-md border bg-background px-2 text-xs"
            value={status}
            onChange={(event) => setStatus(event.target.value)}
          >
            <option value="active">Active</option>
            <option value="archived">Archived</option>
            <option value="all">All statuses</option>
          </select>

          <Button
            size="icon"
            variant="outline"
            title="Manage categories"
            onClick={() => setCategoryOpen(true)}
          >
            <FolderTree size={15} />
          </Button>

          <Button
            size="icon"
            variant="outline"
            title="Refresh catalogue"
            disabled={loading}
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
            New item
          </Button>
        </div>
      </div>

      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}

      {loading ? (
        <p className="p-8 text-center text-xs text-muted-foreground">Loading catalogue...</p>
      ) : (
        <div
          className={`grid min-h-0 flex-1 gap-3 ${
            selected ? 'grid-cols-[minmax(0,1fr)_320px]' : 'grid-cols-1'
          }`}
        >
          <div className="min-w-0">
            <ServiceTable services={services} selectedId={selected?.id} onSelect={setSelected} />
          </div>

          {selected && (
            <ServiceDetails
              service={selected}
              busy={busy}
              onClose={() => setSelected(null)}
              onEdit={() => {
                setEditing(selected);
                setDialogOpen(true);
              }}
              onStatusChange={changeStatus}
            />
          )}
        </div>
      )}

      {dialogOpen && (
        <ServiceDialog
          service={editing}
          categories={categories}
          onClose={() => setDialogOpen(false)}
          onSaved={handleSaved}
        />
      )}

      {categoryOpen && (
        <CategoryManager onClose={() => setCategoryOpen(false)} onChanged={refresh} />
      )}
    </div>
  );
}
