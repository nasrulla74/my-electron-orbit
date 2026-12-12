import React from 'react';
import { Plus, Trash2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

import { newSalesLine } from './sales-editor-utils.js';

export default function SalesLinesEditor({
  lines,
  services,
  currency,
  calculatedLines,
  disabled,
  onChange,
}) {
  function update(key, changes) {
    onChange(lines.map((line) => (line.key === key ? { ...line, ...changes } : line)));
  }

  function selectService(line, serviceId) {
    const service = services.find((item) => String(item.id) === serviceId);

    if (!service) {
      update(line.key, {
        service_id: '',
        service_name: '',
        description: '',
        unit_of_measure: 'Unit',
        unit_price: '',
      });

      return;
    }

    const price = currency === 'USD' ? service.usd_price_minor : service.mvr_price_minor;

    update(line.key, {
      service_id: service.id,
      service_name: service.name,
      description: service.description || '',
      unit_of_measure: service.unit_of_measure,
      unit_price: price == null ? '' : (price / 100).toFixed(2),
    });
  }

  return (
    <div className="space-y-2">
      <div className="overflow-auto rounded-md border">
        <table className="w-full text-left text-xs">
          <thead className="border-b bg-muted/40">
            <tr>
              <th className="min-w-64 p-2">Product / Service</th>

              <th className="w-24 p-2">Qty</th>
              <th className="w-32 p-2">Unit price</th>
              <th className="w-24 p-2">Disc. %</th>
              <th className="w-24 p-2">Tax %</th>
              <th className="w-32 p-2">Total</th>
              <th className="w-10 p-2" />
            </tr>
          </thead>

          <tbody>
            {lines.map((line, index) => (
              <tr key={line.key} className="border-b align-top">
                <td className="space-y-2 p-2">
                  <select
                    className="h-8 w-full rounded-md border bg-background px-2 text-xs"
                    value={line.service_id}
                    disabled={disabled}
                    onChange={(event) => selectService(line, event.target.value)}
                  >
                    <option value="">Manual line</option>

                    {line.service_id &&
                      !services.some((item) => item.id === Number(line.service_id)) && (
                        <option value={line.service_id}>{line.service_name} (existing)</option>
                      )}

                    {services.map((service) => (
                      <option key={service.id} value={service.id}>
                        {service.code} — {service.name}
                      </option>
                    ))}
                  </select>

                  <Input
                    className="h-8 text-xs"
                    placeholder="Service name"
                    value={line.service_name}
                    disabled={disabled}
                    onChange={(event) =>
                      update(line.key, {
                        service_name: event.target.value,
                      })
                    }
                  />

                  <textarea
                    className="min-h-12 w-full rounded-md border bg-background p-2 text-xs"
                    placeholder="Description..."
                    value={line.description || ''}
                    disabled={disabled}
                    onChange={(event) =>
                      update(line.key, {
                        description: event.target.value,
                      })
                    }
                  />

                  <Input
                    className="h-8 text-xs"
                    placeholder="Unit"
                    value={line.unit_of_measure}
                    disabled={disabled}
                    onChange={(event) =>
                      update(line.key, {
                        unit_of_measure: event.target.value,
                      })
                    }
                  />
                </td>

                {['quantity', 'unit_price', 'discount', 'tax'].map((field) => (
                  <td key={field} className="p-2">
                    <Input
                      className="h-8 text-xs"
                      inputMode="decimal"
                      aria-label={field}
                      value={line[field]}
                      disabled={disabled}
                      onChange={(event) =>
                        update(line.key, {
                          [field]: event.target.value,
                        })
                      }
                    />
                  </td>
                ))}

                <td className="whitespace-nowrap p-2 font-medium">
                  {calculatedLines?.[index]
                    ? (calculatedLines[index].total_minor / 100).toFixed(2)
                    : '—'}
                </td>

                <td className="p-2">
                  <Button
                    size="icon"
                    variant="ghost"
                    title="Remove line"
                    aria-label="Remove line"
                    disabled={disabled || lines.length === 1}
                    onClick={() => onChange(lines.filter((item) => item.key !== line.key))}
                  >
                    <Trash2 size={14} />
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={disabled}
        onClick={() => onChange([...lines, newSalesLine()])}
      >
        <Plus size={14} />
        Add line
      </Button>
    </div>
  );
}
