import React, { useEffect, useState } from 'react';
import { Plus, Pencil, Trash2, Star, MapPin, RefreshCw } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';

import AddressDialog from './AddressDialog.jsx';
import { addressApi } from '../address-api.js';

export default function CustomerAddresses({ customerId }) {
  const [addresses, setAddresses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState(null);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setLoading(true);
      setError('');

      try {
        const data = await addressApi.list(customerId);

        if (!cancelled) {
          setAddresses(data);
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
  }, [customerId, refreshKey]);

  function refresh() {
    setRefreshKey((value) => value + 1);
  }

  async function perform(action, address) {
    if (busy || loading) return;

    if (action === 'remove' && !window.confirm(`Remove address "${address.label}"?`)) {
      return;
    }

    setBusy(true);
    setError('');

    try {
      await addressApi[action](customerId, address.id);

      refresh();
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="text-xs font-semibold">Customer addresses</h3>

          <p className="text-xs text-muted-foreground">{addresses.length} addresses</p>
        </div>

        <div className="flex gap-1">
          <Button
            size="icon"
            variant="outline"
            title="Refresh addresses"
            aria-label="Refresh addresses"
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
            Add
          </Button>
        </div>
      </div>

      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}

      {loading ? (
        <p className="py-5 text-center text-xs text-muted-foreground">Loading addresses...</p>
      ) : addresses.length === 0 ? (
        <div className="rounded-md border border-dashed p-6 text-center">
          <MapPin size={24} className="mx-auto mb-2 text-muted-foreground" />

          <p className="text-xs text-muted-foreground">No additional addresses.</p>
        </div>
      ) : (
        addresses.map((address) => (
          <div key={address.id} className="space-y-2 rounded-md border bg-card p-3">
            <div className="flex items-start gap-2">
              <MapPin size={18} className="shrink-0" />

              <div className="min-w-0 flex-1">
                <h4 className="break-words text-xs font-semibold">{address.label}</h4>

                <div className="mt-1 flex flex-wrap gap-1">
                  <Badge variant="outline" className="capitalize">
                    {address.address_type}
                  </Badge>

                  {Boolean(address.is_default) && <Badge variant="secondary">Default</Badge>}
                </div>
              </div>
            </div>

            <div className="space-y-1 break-words text-xs">
              {[
                address.address_line_1,
                address.address_line_2,
                address.island,
                address.atoll,
                address.postal_code,
                address.country,
              ]
                .filter(Boolean)
                .map((line, index) => (
                  <p key={index}>{line}</p>
                ))}
            </div>

            <div className="flex justify-end gap-1 border-t pt-2">
              {!address.is_default && (
                <Button
                  size="icon"
                  variant="ghost"
                  title="Set default address"
                  aria-label="Set default address"
                  disabled={busy}
                  onClick={() => perform('setDefault', address)}
                >
                  <Star size={14} />
                </Button>
              )}

              <Button
                size="icon"
                variant="ghost"
                title="Edit address"
                aria-label="Edit address"
                disabled={busy}
                onClick={() => {
                  setEditing(address);
                  setDialogOpen(true);
                }}
              >
                <Pencil size={14} />
              </Button>

              <Button
                size="icon"
                variant="ghost"
                title="Remove address"
                aria-label="Remove address"
                disabled={busy}
                onClick={() => perform('remove', address)}
              >
                <Trash2 size={14} />
              </Button>
            </div>
          </div>
        ))
      )}

      {dialogOpen && (
        <AddressDialog
          customerId={customerId}
          address={editing}
          onClose={() => setDialogOpen(false)}
          onSaved={() => {
            setDialogOpen(false);
            setEditing(null);
            refresh();
          }}
        />
      )}
    </div>
  );
}
