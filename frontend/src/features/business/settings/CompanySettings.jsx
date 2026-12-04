import React, { useEffect, useState } from 'react';
import { Save, Building2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

const fields = [
  { name: 'name', label: 'Company name', required: true },
  { name: 'registration_number', label: 'Registration number' },
  { name: 'tin', label: 'Tax identification number (TIN)' },
  { name: 'email', label: 'Email address', type: 'email' },
  { name: 'phone', label: 'Phone number' },
  { name: 'website', label: 'Website' },
  { name: 'address', label: 'Registered address' },
];

export default function CompanySettings({ onSaved }) {
  const [company, setCompany] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    loadCompany();
  }, []);

  async function loadCompany() {
    setLoading(true);
    setError('');

    try {
      const result = await window.orbit.business.company.get();

      if (result.error) {
        throw new Error(result.error);
      }

      setCompany(result.data);
    } catch (error) {
      setError(error.message);
    } finally {
      setLoading(false);
    }
  }

  function updateField(name, value) {
    setCompany((previous) => ({
      ...previous,
      [name]: value,
    }));

    setMessage('');
  }

  async function saveCompany(event) {
    event.preventDefault();

    setSaving(true);
    setError('');
    setMessage('');

    try {
      const result = await window.orbit.business.company.update(company);

      if (result.error) {
        throw new Error(result.error);
      }

      setCompany(result.data);
      setMessage('Company settings saved.');

      onSaved?.(result.data);
    } catch (error) {
      setError(error.message);
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return <div className="p-4 text-sm text-muted-foreground">Loading company settings...</div>;
  }

  if (!company) {
    return (
      <div className="space-y-3 p-4">
        <p className="text-sm text-destructive">{error || 'Unable to load company.'}</p>

        <Button size="sm" onClick={loadCompany}>
          Retry
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={saveCompany} className="max-w-4xl space-y-4">
      <section className="rounded-md border bg-card">
        <div className="flex items-center gap-2 border-b p-3">
          <Building2 size={17} />

          <h2 className="text-sm font-semibold">Company information</h2>
        </div>

        <div className="grid grid-cols-1 gap-4 p-4 md:grid-cols-2">
          {fields.map((field) => (
            <div key={field.name} className="space-y-1.5">
              <label htmlFor={field.name} className="text-xs font-medium">
                {field.label}
              </label>

              <Input
                id={field.name}
                type={field.type || 'text'}
                value={company[field.name] ?? ''}
                required={field.required}
                disabled={saving}
                onChange={(event) => updateField(field.name, event.target.value)}
              />
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-md border bg-card">
        <div className="border-b p-3">
          <h2 className="text-sm font-semibold">Regional settings</h2>
        </div>

        <div className="grid grid-cols-1 gap-4 p-4 md:grid-cols-3">
          <div className="space-y-1.5">
            <label className="text-xs font-medium">Country</label>
            <Input value={company.country} readOnly />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium">Base currency</label>
            <Input value={company.currency} readOnly />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium">Timezone</label>
            <Input value={company.timezone} readOnly />
          </div>
        </div>
      </section>

      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}

      {message && (
        <p role="status" className="text-xs text-muted-foreground">
          {message}
        </p>
      )}

      <div className="flex justify-end">
        <Button type="submit" size="sm" disabled={saving}>
          <Save size={15} />
          {saving ? 'Saving...' : 'Save changes'}
        </Button>
      </div>
    </form>
  );
}
