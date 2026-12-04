import React, { useEffect, useState } from 'react';
import { Save } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';

import { customerApi } from '../customers/customer-api.js';
import { serviceApi } from '../services/service-api.js';

import { invoiceApi } from './invoice-api.js';
import { calculateDueDate } from './invoice-utils.js';

import { today } from '../sales/sales-utils.js';

import { newSalesLine, existingSalesLine, prepareSalesLines } from '../sales/sales-editor-utils.js';

import SalesLinesEditor from '../sales/SalesLinesEditor.jsx';
import TransactionTotals from '../components/TransactionTotals.jsx';

export default function InvoiceDialog({ invoice, onClose, onSaved }) {
  const [customers, setCustomers] = useState([]);
  const [services, setServices] = useState([]);

  const [form, setForm] = useState({
    customer_id: invoice?.customer_id ?? '',
    invoice_date: invoice?.invoice_date ?? today(),
    due_date: invoice?.due_date ?? today(),
    currency: invoice?.currency ?? 'MVR',
    payment_terms_days: invoice?.payment_terms_days ?? 0,
    customer_reference: invoice?.customer_reference ?? '',
    origin_reference: invoice?.origin_reference ?? '',
    terms_conditions: invoice?.terms_conditions ?? '',
    notes: invoice?.notes ?? '',
  });

  const [lines, setLines] = useState(
    invoice?.lines?.length ? invoice.lines.map(existingSalesLine) : [newSalesLine()],
  );

  const [calculation, setCalculation] = useState(null);
  const [calculationError, setCalculationError] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const salesLinked = Boolean(invoice?.sales_order_id);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const [customerList, serviceList] = await Promise.all([
          customerApi.list({ status: 'active' }),

          serviceApi.list({
            status: 'active',
            sale_enabled: true,
          }),
        ]);

        if (!cancelled) {
          setCustomers(customerList);
          setServices(serviceList);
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
  }, []);

  useEffect(() => {
    let cancelled = false;

    setCalculation(null);
    setCalculationError('');

    const timer = setTimeout(async () => {
      try {
        const prepared = prepareSalesLines(lines);

        const result = await invoiceApi.calculate(prepared);

        if (!cancelled) {
          setCalculation(result);
        }
      } catch (error) {
        if (!cancelled) {
          setCalculationError(error.message);
        }
      }
    }, 250);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [lines]);

  function update(name, value) {
    setForm((previous) => ({
      ...previous,
      [name]: value,
    }));
  }

  function updateDate(name, value) {
    setForm((previous) => {
      const next = {
        ...previous,
        [name]: value,
      };

      next.due_date = calculateDueDate(next.invoice_date, next.payment_terms_days);

      return next;
    });
  }

  function changeCurrency(currency) {
    if (salesLinked || currency === form.currency) return;

    setLines((previous) =>
      previous.map((line) => {
        const service = services.find((item) => item.id === Number(line.service_id));

        const price = currency === 'USD' ? service?.usd_price_minor : service?.mvr_price_minor;

        return {
          ...line,
          unit_price: price == null ? '' : (price / 100).toFixed(2),
        };
      }),
    );

    update('currency', currency);
  }

  function selectCustomer(customerId) {
    if (salesLinked) return;

    const customer = customers.find((item) => item.id === Number(customerId));

    if (!customer) {
      update('customer_id', '');
      return;
    }

    changeCurrency(customer.currency);

    setForm((previous) => ({
      ...previous,
      customer_id: customer.id,
      currency: customer.currency,
      payment_terms_days: customer.payment_terms_days,

      due_date: calculateDueDate(previous.invoice_date, customer.payment_terms_days),
    }));
  }

  async function save(event) {
    event.preventDefault();

    if (saving) return;

    setSaving(true);
    setError('');

    try {
      if (!form.customer_id) {
        throw new Error('Select a customer.');
      }

      const input = {
        ...form,
        customer_id: Number(form.customer_id),
        payment_terms_days: Number(form.payment_terms_days),
        lines: prepareSalesLines(lines),
      };

      const result = invoice
        ? await invoiceApi.update(invoice.id, input)
        : await invoiceApi.create(input);

      onSaved(result);
    } catch (error) {
      setError(error.message);
    } finally {
      setSaving(false);
    }
  }

  function field(name, label, type = 'text', readOnly = false) {
    return (
      <div className="space-y-1">
        <label htmlFor={`invoice-${name}`} className="text-xs font-medium">
          {label}
        </label>

        <Input
          id={`invoice-${name}`}
          type={type}
          value={form[name] ?? ''}
          readOnly={readOnly}
          disabled={saving}
          onChange={(event) => {
            const value = event.target.value;

            if (name === 'invoice_date' || name === 'payment_terms_days') {
              updateDate(name, value);
            } else {
              update(name, value);
            }
          }}
        />
      </div>
    );
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !saving) onClose();
      }}
    >
      <DialogContent className="max-h-[95vh] overflow-auto sm:max-w-6xl">
        <DialogHeader>
          <DialogTitle>{invoice ? 'Edit draft invoice' : 'New invoice'}</DialogTitle>

          <DialogDescription>Create and manage customer invoices.</DialogDescription>
        </DialogHeader>

        {loading ? (
          <p className="p-6 text-xs">Loading invoice information...</p>
        ) : (
          <form onSubmit={save} className="space-y-4">
            {salesLinked && (
              <p className="rounded-md border bg-muted/30 p-3 text-xs">
                Linked sales order: {form.origin_reference}. Customer and currency are locked.
              </p>
            )}

            <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <div className="col-span-2 space-y-1">
                <label className="text-xs font-medium">Customer</label>

                <select
                  className="h-9 w-full rounded-md border bg-background px-2 text-xs"
                  value={form.customer_id}
                  required
                  disabled={saving || salesLinked}
                  onChange={(event) => selectCustomer(event.target.value)}
                >
                  <option value="">Select customer</option>

                  {customers.map((customer) => (
                    <option key={customer.id} value={customer.id}>
                      {customer.customer_number} — {customer.name}
                    </option>
                  ))}
                </select>
              </div>

              {field('invoice_date', 'Invoice date', 'date')}
              {field('due_date', 'Due date', 'date')}

              <div className="space-y-1">
                <label className="text-xs font-medium">Currency</label>

                <select
                  className="h-9 w-full rounded-md border bg-background px-2 text-xs"
                  value={form.currency}
                  disabled={saving || salesLinked}
                  onChange={(event) => changeCurrency(event.target.value)}
                >
                  <option value="MVR">MVR</option>
                  <option value="USD">USD</option>
                </select>
              </div>

              {field('payment_terms_days', 'Payment terms (days)', 'number')}

              {field('customer_reference', 'Customer reference')}

              {field('origin_reference', 'Source document', 'text', salesLinked)}
            </section>

            <section className="space-y-2">
              <h3 className="border-b pb-2 text-xs font-semibold">Invoice lines</h3>

              <SalesLinesEditor
                lines={lines}
                services={services}
                currency={form.currency}
                calculatedLines={calculation?.lines}
                disabled={saving}
                onChange={setLines}
              />
            </section>

            {calculation ? (
              <TransactionTotals totals={calculation.totals} currency={form.currency} />
            ) : (
              <p className="text-right text-xs text-muted-foreground">
                {calculationError || 'Calculating totals...'}
              </p>
            )}

            <div className="grid grid-cols-2 gap-3">
              {[
                ['terms_conditions', 'Terms and conditions'],
                ['notes', 'Internal notes'],
              ].map(([name, label]) => (
                <div key={name} className="space-y-1">
                  <label className="text-xs font-medium">{label}</label>

                  <textarea
                    className="min-h-20 w-full rounded-md border bg-background p-2 text-xs"
                    value={form[name]}
                    disabled={saving}
                    onChange={(event) => update(name, event.target.value)}
                  />
                </div>
              ))}
            </div>

            <div className="flex justify-end gap-2 border-t pt-3">
              <Button type="button" size="sm" variant="outline" disabled={saving} onClick={onClose}>
                Cancel
              </Button>

              <Button type="submit" size="sm" disabled={saving || !calculation}>
                <Save size={15} />

                {saving ? 'Saving...' : 'Save draft'}
              </Button>
            </div>
          </form>
        )}

        {error && (
          <p role="alert" className="text-xs text-destructive">
            {error}
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}
