const { validateInvoice } = require('./invoice-validation.cjs');

const { createInvoiceLineService } = require('./invoice-line-service.cjs');

function createInvoiceRepository(db) {
  const lineService = createInvoiceLineService(db);

  function transaction(operation) {
    db.exec('BEGIN IMMEDIATE');

    try {
      const result = operation();

      db.exec('COMMIT');

      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  function insert(table, record) {
    const fields = Object.keys(record);

    return db
      .prepare(
        `
      INSERT INTO ${table} (
        ${fields.join(', ')}
      )
      VALUES (
        ${fields.map(() => '?').join(', ')}
      )
    `,
      )
      .run(...Object.values(record));
  }

  function getCustomer(companyId, customerId) {
    const customer = db
      .prepare(
        `
      SELECT *
      FROM business_customers
      WHERE company_id = ?
      AND id = ?
    `,
      )
      .get(companyId, customerId);

    if (!customer) {
      throw new Error('Customer not found.');
    }

    if (customer.status !== 'active') {
      throw new Error('Select an active customer.');
    }

    return customer;
  }

  function customerSnapshot(companyId, customer) {
    const address =
      db
        .prepare(
          `
      SELECT *
      FROM business_customer_addresses
      WHERE company_id = ?
      AND customer_id = ?
      AND address_type = 'billing'
      ORDER BY is_default DESC, id ASC
      LIMIT 1
    `,
        )
        .get(companyId, customer.id) || customer;

    return {
      customer_name: customer.legal_name || customer.name,
      customer_tin: customer.tin,

      billing_address:
        [
          address.address_line_1,
          address.address_line_2,
          address.island,
          address.atoll,
          address.postal_code,
          address.country,
        ]
          .filter(Boolean)
          .join(', ') || null,
    };
  }

  function get(companyId, invoiceId) {
    const invoice = db
      .prepare(
        `
      SELECT *
      FROM business_invoices
      WHERE company_id = ?
      AND id = ?
    `,
      )
      .get(companyId, invoiceId);

    if (!invoice) return null;

    const lines = db
      .prepare(
        `
      SELECT *
      FROM business_invoice_lines
      WHERE company_id = ?
      AND invoice_id = ?
      ORDER BY position ASC
    `,
      )
      .all(companyId, invoiceId);

    return {
      ...invoice,
      lines,
    };
  }

  function list(companyId, input = {}) {
    const conditions = ['company_id = ?'];
    const parameters = [companyId];

    const status = input.status || 'all';
    const type = input.invoice_type || 'all';

    if (!['all', 'draft', 'posted', 'cancelled'].includes(status)) {
      throw new Error('Invalid invoice status.');
    }

    if (!['all', 'invoice', 'credit_note'].includes(type)) {
      throw new Error('Invalid invoice type.');
    }

    if (status !== 'all') {
      conditions.push('status = ?');
      parameters.push(status);
    }

    if (type !== 'all') {
      conditions.push('invoice_type = ?');
      parameters.push(type);
    }

    if (input.customer_id) {
      const customerId = Number(input.customer_id);

      if (!Number.isSafeInteger(customerId) || customerId <= 0) {
        throw new Error('Invalid customer ID.');
      }

      conditions.push('customer_id = ?');
      parameters.push(customerId);
    }

    const search = String(input.search ?? '').trim();

    if (search) {
      const pattern = `%${search}%`;

      conditions.push(`
        (
          invoice_number LIKE ?
          OR customer_name LIKE ?
          OR customer_reference LIKE ?
          OR origin_reference LIKE ?
        )
      `);

      parameters.push(pattern, pattern, pattern, pattern);
    }

    return db
      .prepare(
        `
      SELECT *
      FROM business_invoices
      WHERE ${conditions.join(' AND ')}
      ORDER BY invoice_date DESC, id DESC
    `,
      )
      .all(...parameters);
  }

  function saveLines(companyId, invoiceId, lines) {
    for (const line of lines) {
      insert('business_invoice_lines', {
        company_id: companyId,
        invoice_id: invoiceId,
        ...line,
      });
    }
  }

  // Direct invoice creation

  function create(companyId, input) {
    return transaction(() => {
      const customer = getCustomer(companyId, Number(input.customer_id));

      const data = validateInvoice({
        currency: customer.currency,
        payment_terms_days: customer.payment_terms_days,
        ...input,
        customer_id: customer.id,
      });

      const calculated = lineService.prepare(companyId, data.currency, input.lines);

      const result = insert('business_invoices', {
        company_id: companyId,
        invoice_type: 'invoice',
        status: 'draft',

        ...data,
        ...customerSnapshot(companyId, customer),
        ...calculated.totals,
      });

      const invoiceId = Number(result.lastInsertRowid);

      saveLines(companyId, invoiceId, calculated.lines);

      return get(companyId, invoiceId);
    });
  }

  // Edit draft invoice

  function update(companyId, invoiceId, input) {
    return transaction(() => {
      const existing = get(companyId, invoiceId);

      if (!existing) {
        throw new Error('Invoice not found.');
      }

      if (existing.status !== 'draft') {
        throw new Error('Only draft invoices can be edited.');
      }

      if (existing.invoice_type !== 'invoice') {
        throw new Error('Credit note editing is not yet available.');
      }

      const merged = {
        ...existing,
        ...input,
      };

      if (
        !Object.hasOwn(input, 'due_date') &&
        (Object.hasOwn(input, 'invoice_date') || Object.hasOwn(input, 'payment_terms_days'))
      ) {
        merged.due_date = null;
      }

      const data = validateInvoice(merged);

      if (
        existing.sales_order_id &&
        (data.customer_id !== existing.customer_id || data.currency !== existing.currency)
      ) {
        throw new Error('Customer and currency cannot be changed on a sales-linked invoice.');
      }

      if (data.currency !== existing.currency && !Object.hasOwn(input, 'lines')) {
        throw new Error('Review all line prices before changing currency.');
      }

      const customer = getCustomer(companyId, data.customer_id);

      const calculated = lineService.prepare(
        companyId,
        data.currency,
        input.lines ?? existing.lines,
        existing.lines,
      );

      const snapshot =
        data.customer_id === existing.customer_id
          ? {
              customer_name: existing.customer_name,
              customer_tin: existing.customer_tin,
              billing_address: existing.billing_address,
            }
          : customerSnapshot(companyId, customer);

      const record = {
        ...data,
        ...snapshot,
        ...calculated.totals,
      };

      const fields = Object.keys(record);

      db.prepare(
        `
        UPDATE business_invoices
        SET
          ${fields.map((field) => `${field} = ?`).join(', ')},
          updated_at = CURRENT_TIMESTAMP

        WHERE company_id = ?
        AND id = ?
      `,
      ).run(...Object.values(record), companyId, invoiceId);

      db.prepare(
        `
        DELETE FROM business_invoice_lines
        WHERE company_id = ?
        AND invoice_id = ?
      `,
      ).run(companyId, invoiceId);

      saveLines(companyId, invoiceId, calculated.lines);

      return get(companyId, invoiceId);
    });
  }

  // Cancel draft invoice

  function cancel(companyId, invoiceId) {
    return transaction(() => {
      const invoice = get(companyId, invoiceId);

      if (!invoice) {
        throw new Error('Invoice not found.');
      }

      if (invoice.status !== 'draft') {
        throw new Error('Only draft invoices can be cancelled.');
      }

      db.prepare(
        `
        UPDATE business_invoices
        SET
          status = 'cancelled',
          cancelled_at = CURRENT_TIMESTAMP,
          updated_at = CURRENT_TIMESTAMP

        WHERE company_id = ?
        AND id = ?
      `,
      ).run(companyId, invoiceId);

      return get(companyId, invoiceId);
    });
  }

  return {
    list,
    get,
    create,
    update,
    cancel,
  };
}

module.exports = {
  createInvoiceRepository,
};
