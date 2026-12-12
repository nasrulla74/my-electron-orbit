import React, { useEffect, useState } from 'react';

import { Plus, Pencil, Trash2, Star, UserRound, RefreshCw, Mail, Phone } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';

import ContactDialog from './ContactDialog.jsx';
import { contactApi } from '../contact-api.js';

export default function CustomerContacts({ customerId }) {
  const [contacts, setContacts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState(null);

  useEffect(() => {
    let cancelled = false;

    async function loadContacts() {
      setLoading(true);
      setError('');

      try {
        const data = await contactApi.list(customerId);

        if (!cancelled) {
          setContacts(data);
        }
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

    loadContacts();

    return () => {
      cancelled = true;
    };
  }, [customerId, refreshKey]);

  function refresh() {
    setRefreshKey((value) => value + 1);
  }

  function openNewContact() {
    setEditing(null);
    setDialogOpen(true);
  }

  function openEditContact(contact) {
    setEditing(contact);
    setDialogOpen(true);
  }

  function handleSaved() {
    setDialogOpen(false);
    setEditing(null);
    refresh();
  }

  async function setPrimary(contact) {
    if (busy || loading) return;

    setBusy(true);
    setError('');

    try {
      await contactApi.setPrimary(customerId, contact.id);

      refresh();
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }

  async function removeContact(contact) {
    if (busy || loading) return;

    const confirmed = window.confirm(`Remove contact "${contact.name}"?`);

    if (!confirmed) return;

    setBusy(true);
    setError('');

    try {
      await contactApi.remove(customerId, contact.id);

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
          <h3 className="text-xs font-semibold">Contact persons</h3>

          <p className="text-xs text-muted-foreground">{contacts.length} contacts</p>
        </div>

        <div className="flex gap-1">
          <Button
            size="icon"
            variant="outline"
            title="Refresh contacts"
            aria-label="Refresh contacts"
            disabled={loading || busy}
            onClick={refresh}
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
          </Button>

          <Button size="sm" disabled={loading || busy} onClick={openNewContact}>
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
        <p className="py-5 text-center text-xs text-muted-foreground">Loading contacts...</p>
      ) : contacts.length === 0 ? (
        <div className="rounded-md border border-dashed p-6 text-center">
          <UserRound size={25} className="mx-auto mb-2 text-muted-foreground" />

          <p className="text-xs text-muted-foreground">No contacts added.</p>
        </div>
      ) : (
        contacts.map((contact) => (
          <div key={contact.id} className="space-y-2 rounded-md border bg-card p-3">
            <div className="flex items-start gap-2">
              <div className="rounded-md border bg-muted p-2">
                <UserRound size={17} />
              </div>

              <div className="min-w-0 flex-1">
                <h4 className="break-words text-xs font-semibold">{contact.name}</h4>

                <p className="text-xs text-muted-foreground">
                  {contact.designation || 'Contact person'}
                </p>

                {contact.department && (
                  <p className="text-xs text-muted-foreground">{contact.department}</p>
                )}

                {Boolean(contact.is_primary) && (
                  <Badge variant="outline" className="mt-1">
                    Primary
                  </Badge>
                )}
              </div>
            </div>

            {contact.email && (
              <div className="flex items-center gap-2 text-xs">
                <Mail size={13} className="shrink-0" />
                <span className="break-all">{contact.email}</span>
              </div>
            )}

            {[contact.phone, contact.mobile].filter(Boolean).map((number, index) => (
              <div key={index} className="flex items-center gap-2 text-xs">
                <Phone size={13} />
                {number}
              </div>
            ))}

            <div className="flex justify-end gap-1 border-t pt-2">
              {!contact.is_primary && (
                <Button
                  size="icon"
                  variant="ghost"
                  title="Set as primary contact"
                  aria-label="Set as primary contact"
                  disabled={busy}
                  onClick={() => setPrimary(contact)}
                >
                  <Star size={14} />
                </Button>
              )}

              <Button
                size="icon"
                variant="ghost"
                title="Edit contact"
                aria-label="Edit contact"
                disabled={busy}
                onClick={() => openEditContact(contact)}
              >
                <Pencil size={14} />
              </Button>

              <Button
                size="icon"
                variant="ghost"
                title="Remove contact"
                aria-label="Remove contact"
                disabled={busy}
                onClick={() => removeContact(contact)}
              >
                <Trash2 size={14} />
              </Button>
            </div>
          </div>
        ))
      )}

      {dialogOpen && (
        <ContactDialog
          customerId={customerId}
          contact={editing}
          onClose={() => setDialogOpen(false)}
          onSaved={handleSaved}
        />
      )}
    </div>
  );
}
