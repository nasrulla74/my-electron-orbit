import React from 'react';

import { Building2, CalendarDays, Bot } from 'lucide-react';

import { IconButton } from '@/components/common/icon-button';

import {
  accountingPeriodOptions,
  getAccountingPeriod,
  isValidAccountingPeriod,
} from './accounting-period';

export default function AccountingContextBar({
  company,
  connection,
  period,
  onPeriodChange,
  onSelectCompany,
}) {
  const validPeriod = isValidAccountingPeriod(period);

  const fieldClass =
    'h-8 rounded-md border border-border bg-background px-2 text-xs text-foreground';

  function changePreset(preset) {
    if (preset === 'custom') {
      onPeriodChange({
        ...period,
        preset: 'custom',
      });

      return;
    }

    onPeriodChange(getAccountingPeriod(preset));
  }

  function changeDate(field, value) {
    onPeriodChange({
      ...period,
      preset: 'custom',
      [field]: value,
    });
  }

  return (
    <section className="space-y-2 rounded-md border border-border bg-card px-3 py-2">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="flex min-w-0 items-center gap-2">
          <IconButton
            icon={Building2}
            label="Select company"
            variant="outline"
            onClick={onSelectCompany}
          />

          <div className="min-w-0">
            <div className="truncate text-xs font-medium">
              {company?.company_name || 'No company selected'}
            </div>

            <div className="truncate text-[11px] text-muted-foreground">
              {company
                ? company.connection_name
                : connection
                  ? connection.name
                  : 'Select an Odoo company'}
            </div>
          </div>
        </div>

        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5">
            <CalendarDays size={15} className="text-muted-foreground" />

            <select
              aria-label="Accounting period"
              className={fieldClass}
              value={period.preset}
              onChange={(event) => changePreset(event.target.value)}
            >
              {accountingPeriodOptions.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>

          <input
            type="date"
            aria-label="Start date"
            style={{ width: 140, flexShrink: 0 }}
            title="Start date"
            className={fieldClass}
            value={period.date_from}
            onChange={(event) => changeDate('date_from', event.target.value)}
          />

          <span className="text-xs text-muted-foreground">to</span>

          <input
            type="date"
            aria-label="End date"
            style={{ width: 140, flexShrink: 0 }}
            title="End date"
            className={fieldClass}
            value={period.date_to}
            onChange={(event) => changeDate('date_to', event.target.value)}
          />

          <div
            title="Company base currency"
            className="flex h-8 items-center rounded-md border border-border px-2 text-xs font-medium"
          >
            {company?.currency_name || '—'}
          </div>

          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Bot size={15} />
            Appeul Accountant
          </div>
        </div>
      </div>

      {!validPeriod && (
        <div role="alert" className="text-xs text-destructive">
          Select a valid accounting period. The start date must not be later than the end date.
        </div>
      )}
    </section>
  );
}
