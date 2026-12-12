const { createInvoiceRepository } = require('./invoice-repository.cjs');

const { createAccountingInitializer } = require('../accounting/accounting-initializer.cjs');

const { createAccountRepository } = require('../accounting/account-repository.cjs');

const { createJournalRepository } = require('../accounting/journal-repository.cjs');

const { createJournalSequence } = require('../accounting/journal-sequence.cjs');

const { createJournalEntryRepository } = require('../accounting/journal-entry-repository.cjs');

const { calculateTransaction } = require('../calculations/transaction-calculator.cjs');

const { validId } = require('../sales/sales-validation.cjs');

function createInvoicePostingService(db) {
  const invoices = createInvoiceRepository(db);
  const accounting = createAccountingInitializer(db);
  const accounts = createAccountRepository(db);
  const journals = createJournalRepository(db);
  const sequences = createJournalSequence(db);
  const entries = createJournalEntryRepository(db);

  function verifyAccount(companyId, accountId, expectedType) {
    const account = accounts.get(companyId, accountId);

    if (!account || account.status !== 'active' || account.account_type !== expectedType) {
      throw new Error(`Invalid ${expectedType} account configuration.`);
    }

    return account;
  }

  function post(companyId, invoiceId, input = {}) {
    validId(invoiceId, 'invoice ID');

    // Initialize accounting outside the posting transaction.

    const settings = accounting.initialize(companyId);

    db.exec('BEGIN IMMEDIATE');

    try {
      const invoice = invoices.get(companyId, invoiceId);

      if (!invoice) {
        throw new Error('Invoice not found.');
      }

      if (invoice.status !== 'draft') {
        throw new Error('Only draft invoices can be posted.');
      }

      if (invoice.invoice_type !== 'invoice') {
        throw new Error('Credit note posting is not yet available.');
      }

      if (invoice.currency !== 'MVR') {
        throw new Error('USD posting requires exchange rate support.');
      }

      if (!invoice.lines.length) {
        throw new Error('Invoice contains no lines.');
      }

      if (invoice.total_minor <= 0) {
        throw new Error('Invoice total must be greater than zero.');
      }

      const journalId = validId(
        input.journal_id ?? invoice.journal_id ?? settings.sales_journal_id,
        'journal ID',
      );

      const journal = journals.get(companyId, journalId);

      if (!journal || journal.status !== 'active' || journal.journal_type !== 'sale') {
        throw new Error('Select an active sales journal.');
      }

      if (journal.currency && journal.currency !== invoice.currency) {
        throw new Error('Invalid journal currency.');
      }

      const existingEntry = entries.findBySource(companyId, 'invoice', invoiceId);

      if (existingEntry) {
        throw new Error('An accounting entry already exists for this invoice.');
      }

      // Recalculate and verify all invoice totals.

      const calculated = calculateTransaction(invoice.lines);

      for (const field of Object.keys(calculated.totals)) {
        if (calculated.totals[field] !== invoice[field]) {
          throw new Error('Invoice totals do not match the invoice lines.');
        }

        for (let i = 0; i < invoice.lines.length; i++) {
          if (calculated.lines[i][field] !== invoice.lines[i][field]) {
            throw new Error('Invoice line totals are invalid.');
          }
        }
      }

      const receivable = verifyAccount(companyId, settings.receivable_account_id, 'receivable');

      const income = verifyAccount(
        companyId,
        journal.default_account_id ?? settings.sales_income_account_id,
        'income',
      );

      const taxAccount =
        invoice.tax_minor > 0
          ? verifyAccount(companyId, settings.tax_payable_account_id, 'tax_payable')
          : null;

      // Allocate permanent invoice number.

      const invoiceNumber = sequences.next(companyId, journalId, 'invoice', invoice.invoice_date);

      const journalLines = [
        {
          account_id: receivable.id,
          customer_id: invoice.customer_id,
          description: invoiceNumber,
          debit_minor: invoice.total_minor,
          credit_minor: 0,
          maturity_date: invoice.due_date,
        },
      ];

      // Record income separately for each invoice line.

      for (const line of invoice.lines) {
        if (line.untaxed_minor === 0) continue;

        journalLines.push({
          account_id: income.id,
          customer_id: invoice.customer_id,
          description: line.service_name,
          debit_minor: 0,
          credit_minor: line.untaxed_minor,
        });
      }

      // Record tax liability, when applicable.

      if (taxAccount) {
        journalLines.push({
          account_id: taxAccount.id,
          customer_id: invoice.customer_id,
          description: 'Sales tax',
          debit_minor: 0,
          credit_minor: invoice.tax_minor,
        });
      }

      // Post the journal entry within the same transaction.

      const entry = entries.postWithinTransaction(companyId, {
        journal_id: journalId,
        entry_date: invoice.invoice_date,
        source_type: 'invoice',
        source_id: invoiceId,
        reference: invoiceNumber,
        description: invoice.customer_name,
        currency: invoice.currency,
        lines: journalLines,
      });

      // Update the invoice only after successful posting.

      db.prepare(
        `
        UPDATE business_invoices
        SET
          invoice_number = ?,
          journal_id = ?,
          journal_entry_id = ?,
          status = 'posted',
          posted_at = CURRENT_TIMESTAMP,
          updated_at = CURRENT_TIMESTAMP
        WHERE company_id = ?
        AND id = ?
        AND status = 'draft'
      `,
      ).run(invoiceNumber, journalId, entry.id, companyId, invoiceId);

      const postedInvoice = invoices.get(companyId, invoiceId);

      db.exec('COMMIT');

      return {
        invoice: postedInvoice,
        journal_entry: entry,
      };
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  return {
    post,
  };
}

module.exports = {
  createInvoicePostingService,
};
