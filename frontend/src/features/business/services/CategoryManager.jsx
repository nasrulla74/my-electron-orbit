import React, { useEffect, useState } from 'react';

import { Plus, Save, Pencil, Archive, ArchiveRestore } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';

import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';

import { categoryApi } from './service-api.js';

export default function CategoryManager({ onClose, onChanged }) {
  const [categories, setCategories] = useState([]);
  const [editing, setEditing] = useState(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function load() {
    try {
      setCategories(await categoryApi.list({ status: 'all' }));
    } catch (error) {
      setError(error.message);
    }
  }

  useEffect(() => {
    load();
  }, []);

  function reset() {
    setEditing(null);
    setName('');
    setDescription('');
  }

  async function save(event) {
    event.preventDefault();

    if (busy) return;

    setBusy(true);
    setError('');

    try {
      const input = { name, description };

      if (editing) {
        await categoryApi.update(editing.id, input);
      } else {
        await categoryApi.create(input);
      }

      reset();
      await load();
      onChanged?.();
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }

  async function changeStatus(category) {
    if (busy) return;

    setBusy(true);
    setError('');

    try {
      await categoryApi.changeStatus(
        category.id,
        category.status === 'active' ? 'archived' : 'active',
      );

      await load();
      onChanged?.();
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
      <DialogContent className="max-h-[90vh] overflow-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Product & service categories</DialogTitle>

          <DialogDescription>Organize your service catalogue.</DialogDescription>
        </DialogHeader>

        <form onSubmit={save} className="space-y-2 rounded-md border p-3">
          <Input
            placeholder="Category name"
            value={name}
            required
            disabled={busy}
            onChange={(event) => setName(event.target.value)}
          />

          <Input
            placeholder="Description"
            value={description}
            disabled={busy}
            onChange={(event) => setDescription(event.target.value)}
          />

          <div className="flex justify-end gap-2">
            {editing && (
              <Button type="button" variant="ghost" size="sm" onClick={reset}>
                Cancel edit
              </Button>
            )}

            <Button type="submit" size="sm" disabled={busy}>
              {editing ? <Save size={14} /> : <Plus size={14} />}
              {editing ? 'Save category' : 'Add category'}
            </Button>
          </div>
        </form>

        {error && (
          <p role="alert" className="text-xs text-destructive">
            {error}
          </p>
        )}

        <div className="overflow-auto rounded-md border">
          {categories.map((category) => (
            <div key={category.id} className="flex items-center justify-between gap-2 border-b p-3">
              <div className="min-w-0">
                <p className="break-words text-xs font-medium">{category.name}</p>

                <Badge variant="outline" className="mt-1 capitalize">
                  {category.status}
                </Badge>
              </div>

              <div className="flex shrink-0 gap-1">
                <Button
                  size="icon"
                  variant="ghost"
                  title="Edit category"
                  disabled={busy}
                  onClick={() => {
                    setEditing(category);
                    setName(category.name);
                    setDescription(category.description || '');
                  }}
                >
                  <Pencil size={14} />
                </Button>

                <Button
                  size="icon"
                  variant="ghost"
                  title={category.status === 'active' ? 'Archive category' : 'Restore category'}
                  disabled={busy}
                  onClick={() => changeStatus(category)}
                >
                  {category.status === 'active' ? (
                    <Archive size={14} />
                  ) : (
                    <ArchiveRestore size={14} />
                  )}
                </Button>
              </div>
            </div>
          ))}

          {!categories.length && (
            <p className="p-5 text-center text-xs text-muted-foreground">No categories created.</p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
