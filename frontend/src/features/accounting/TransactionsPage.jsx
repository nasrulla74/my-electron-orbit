import React, { useEffect, useState } from 'react';

import { ReceiptText, RefreshCw, ChevronLeft, ChevronRight } from 'lucide-react';

import { IconButton } from '@/components/common/icon-button';
import { StatusIndicator } from '@/components/common/status-indicator';
import { LoadingState } from '@/components/common/loading-state';
import { EmptyState } from '@/components/common/empty-state';
import { SplitView } from '@/components/common/split-view';
import TransactionDetailPanel from './TransactionDetailPanel.jsx';
import { formatAmount, paymentStates, getPaymentTone } from './accounting-format';

import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

import { isValidAccountingPeriod } from './accounting-period';

const PAGE_SIZE = 50;

const transactionTypes = {
  all: 'All transactions',
  entry: 'Journal entry',
  out_invoice: 'Customer invoice',
  in_invoice: 'Vendor bill',
  out_refund: 'Customer credit note',
  in_refund: 'Vendor credit note',
  out_receipt: 'Sales receipt',
  in_receipt: 'Purchase receipt',
};
const invoiceTypes = {
  out_invoice: 'Customer invoices',
  in_invoice: 'Vendor bills',
  out_refund: 'Customer credit notes',
  in_refund: 'Vendor credit notes',
};

const transactionStates = {
  all: 'All statuses',
  draft: 'Draft',
  posted: 'Posted',
  cancel: 'Cancelled',
};

export default function TransactionsPage({
  company,
  period,
  onSelectCompany,
  mode = 'transactions',
}) {
  const [state, setState] = useState('all');
  const invoiceMode = mode === 'invoices';

  const [moveType, setMoveType] = useState(invoiceMode ? 'out_invoice' : 'all');

  const availableTypes = invoiceMode ? invoiceTypes : transactionTypes;

  const [records, setRecords] = useState([]);
  const [cursors, setCursors] = useState([0]);
  const [nextCursor, setNextCursor] = useState(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const [retrievedAt, setRetrievedAt] = useState('');
  const [selectedId, setSelectedId] = useState(null);

  const afterId = cursors[cursors.length - 1];

  const validPeriod = isValidAccountingPeriod(period);

  const selected = records.find((record) => record.id === selectedId);

  useEffect(() => {
    if (!company || !validPeriod) return;

    let active = true;

    setLoading(true);
    setError('');
    setRecords([]);
    setSelectedId(null);
    setNextCursor(null);

    async function load() {
      try {
        const result = await window.orbit.accounting.listTransactions({
          connection_id: company.connection_id,
          company_id: company.company_id,
          date_from: period.date_from,
          date_to: period.date_to,
          state,
          move_type: moveType,
          limit: PAGE_SIZE,
          after_id: afterId,
        });

        if (result.error) {
          throw new Error(result.error);
        }

        if (active) {
          setRecords(result.data.records || []);

          setNextCursor(result.data.next_cursor ?? null);

          setRetrievedAt(result.data.retrieved_at || '');
        }
      } catch (err) {
        if (active) {
          setError(err.message);
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    void load();

    return () => {
      active = false;
    };

    const selected = records.find((record) => record.id === selectedId);
  }, [
    company?.connection_id,
    company?.connection_revision,
    company?.company_id,
    period.date_from,
    period.date_to,
    validPeriod,
    state,
    moveType,
    afterId,
    revision,
  ]);

  function refresh() {
    setCursors([0]);
    setRevision((value) => value + 1);
  }

  function nextPage() {
    if (loading || nextCursor === null) return;

    setCursors((previous) => [...previous, nextCursor]);
  }

  function previousPage() {
    if (loading || cursors.length <= 1) return;

    setCursors((previous) => previous.slice(0, -1));
  }

  if (!company) {
    return (
      <EmptyState
        icon={ReceiptText}
        title="No company selected"
        description="Select an authorized Odoo company to view transactions."
        action={
          <button
            type="button"
            className="rounded-md border border-border px-3 py-2 text-xs hover:bg-muted"
            onClick={onSelectCompany}
          >
            Select company
          </button>
        }
      />
    );
  }

  if (!validPeriod) {
    return (
      <EmptyState
        title="Invalid accounting period"
        description="Select a valid start and end date."
      />
    );
  }

  const selectClass =
    'h-8 rounded-md border border-border bg-background px-2 text-xs text-foreground';

  return (
    <SplitView
      className="min-h-96"
      details={
        selected && !loading && !error ? (
          <TransactionDetailPanel
            key={`${company.connection_id}:${company.company_id}:${selected.id}`}
            company={company}
            period={period}
            transaction={selected}
            onClose={() => setSelectedId(null)}
          />
        ) : undefined
      }
    >
      <div className="min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-2">
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Transaction type"
              className={selectClass}
              value={moveType}
              onChange={(event) => {
                setCursors([0]);
                setMoveType(event.target.value);
              }}
            >
              {Object.entries(availableTypes).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>

            <select
              aria-label="Transaction status"
              className={selectClass}
              value={state}
              onChange={(event) => {
                setCursors([0]);
                setState(event.target.value);
              }}
            >
              {Object.entries(transactionStates).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>

          <IconButton
            icon={RefreshCw}
            label="Refresh transactions"
            disabled={loading}
            onClick={refresh}
          />
        </div>

        {error && (
          <div
            role="alert"
            className="m-3 rounded-md border border-destructive p-2 text-xs text-destructive"
          >
            {error}
          </div>
        )}

        {loading ? (
          <LoadingState message="Retrieving Odoo transactions..." />
        ) : error ? null : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted">
                  {[
                    'Number',
                    'Date',
                    ...(invoiceMode ? ['Due date'] : []),
                    'Reference',
                    ...(invoiceMode ? [] : ['Type']),
                    'Journal',
                    'Partner',
                    'Currency',
                    ...(invoiceMode ? ['Untaxed', 'Tax', 'Total', 'Outstanding', 'Payment'] : []),
                    'Status',
                  ].map((label) => (
                    <TableHead key={label} className="h-8 whitespace-nowrap px-3 text-xs">
                      {label}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>

              <TableBody>
                {records.length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={invoiceMode ? 13 : 8}
                      className="h-28 text-center text-xs text-muted-foreground"
                    >
                      No transactions found for the selected period.
                    </TableCell>
                  </TableRow>
                ) : (
                  records.map((record) => (
                    <TableRow
                      key={record.id}
                      tabIndex={0}
                      onClick={() => setSelectedId(record.id)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault();
                          setSelectedId(record.id);
                        }
                      }}
                      className={`h-9 cursor-pointer transition-colors ${
                        selectedId === record.id ? 'bg-accent hover:bg-accent' : 'hover:bg-muted/60'
                      }`}
                    >
                      <TableCell className="px-3 text-xs font-medium">
                        {record.name || '—'}
                      </TableCell>

                      <TableCell className="whitespace-nowrap px-3 text-xs">
                        {invoiceMode ? record.invoice_date || '—' : record.date}
                      </TableCell>

                      {invoiceMode && (
                        <TableCell className="whitespace-nowrap px-3 text-xs">
                          {record.due_date || '—'}
                        </TableCell>
                      )}
                      <TableCell className="px-3 text-xs">{record.reference || '—'}</TableCell>

                      {!invoiceMode && (
                        <TableCell className="whitespace-nowrap px-3 text-xs">
                          {transactionTypes[record.move_type] || record.move_type}
                        </TableCell>
                      )}

                      <TableCell className="px-3 text-xs">{record.journal_name || '—'}</TableCell>

                      <TableCell className="px-3 text-xs">{record.partner_name || '—'}</TableCell>

                      <TableCell className="px-3 text-xs">{record.currency || '—'}</TableCell>
                      {invoiceMode && (
                        <>
                          <TableCell className="whitespace-nowrap px-3 text-right text-xs tabular-nums">
                            {formatAmount(record.amount_untaxed)}
                          </TableCell>

                          <TableCell className="whitespace-nowrap px-3 text-right text-xs tabular-nums">
                            {formatAmount(record.amount_tax)}
                          </TableCell>

                          <TableCell className="whitespace-nowrap px-3 text-right text-xs font-medium tabular-nums">
                            {formatAmount(record.amount_total)}
                          </TableCell>

                          <TableCell className="whitespace-nowrap px-3 text-right text-xs tabular-nums">
                            {record.state === 'posted' ? formatAmount(record.amount_residual) : '—'}
                          </TableCell>

                          <TableCell className="whitespace-nowrap px-3 text-xs">
                            {record.state === 'posted' ? (
                              <StatusIndicator
                                label={
                                  paymentStates[record.payment_state] ||
                                  record.payment_state ||
                                  'Unknown'
                                }
                                tone={getPaymentTone(record.payment_state)}
                              />
                            ) : (
                              '—'
                            )}
                          </TableCell>
                        </>
                      )}
                      <TableCell className="px-3 text-xs">
                        <StatusIndicator
                          label={transactionStates[record.state] || record.state}
                          tone={
                            record.state === 'posted'
                              ? 'success'
                              : record.state === 'draft'
                                ? 'warning'
                                : 'neutral'
                          }
                        />
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        )}

        <div className="flex items-center justify-between gap-2 border-t border-border px-3 py-2">
          <span className="text-xs text-muted-foreground">
            {records.length} records on this page
          </span>

          <div className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground">Page {cursors.length}</span>

            <IconButton
              icon={ChevronLeft}
              label="Previous page"
              disabled={loading || cursors.length <= 1}
              onClick={previousPage}
            />

            <IconButton
              icon={ChevronRight}
              label="Next page"
              disabled={loading || nextCursor === null}
              onClick={nextPage}
            />
          </div>
        </div>

        {invoiceMode && (
          <div className="border-t border-border px-3 py-2 text-[11px] text-muted-foreground">
            Amounts are displayed in each document's currency. Period filters use accounting dates.
            Outstanding balances reflect the current payment status.
          </div>
        )}
        <div className="flex flex-wrap justify-between gap-2 px-3 py-2 text-xs text-muted-foreground">
          <span>{company.company_name} · Read-only</span>

          {!loading && !error && retrievedAt && (
            <span>Retrieved: {new Date(retrievedAt).toLocaleString()}</span>
          )}
        </div>
      </div>
    </SplitView>
  );
}
