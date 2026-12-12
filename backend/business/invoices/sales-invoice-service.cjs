const { createSalesRepository } = require('../sales/sales-repository.cjs');

const { createInvoiceRepository } = require('./invoice-repository.cjs');

const { validateInvoice } = require('./invoice-validation.cjs');

const { calculateTransaction } = require('../calculations/transaction-calculator.cjs');

function createSalesInvoiceService(db) {
  const sales = createSalesRepository(db);
  const invoices = createInvoiceRepository(db);

  function findInvoice(companyId, orderId) {
    const invoice = db
      .prepare(
        `
      SELECT id
      FROM business_invoices
      WHERE company_id = ?
      AND sales_order_id = ?
      AND invoice_type = 'invoice'
      AND status <> 'cancelled'
    `,
      )
      .get(companyId, orderId);

    return invoice ? invoices.get(companyId, invoice.id) : null;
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

  function createFromSalesOrder(companyId, orderId, input = {}) {
    db.exec('BEGIN IMMEDIATE');

    try {
      const order = sales.get(companyId, orderId);

      if (!order) {
        throw new Error('Sales order not found.');
      }

      if (order.status !== 'confirmed') {
        throw new Error('Confirm the sales order before creating an invoice.');
      }

      const existing = findInvoice(companyId, orderId);

      if (existing) {
        db.exec('COMMIT');

        return {
          created: false,
          invoice: existing,
        };
      }

      if (!order.lines.length) {
        throw new Error('Sales order has no lines.');
      }

      const data = validateInvoice({
        customer_id: order.customer_id,
        currency: order.currency,

        invoice_date: input.invoice_date,
        due_date: input.due_date,

        payment_terms_days: order.payment_terms_days,

        customer_reference: order.customer_reference,

        origin_reference: order.order_number,

        terms_conditions: order.terms_conditions,

        notes: input.notes ?? order.notes,
      });

      const lines = order.lines.map((line, index) => ({
        position: index + 1,

        service_id: line.service_id,
        service_code: line.service_code,
        service_name: line.service_name,
        description: line.description,

        unit_of_measure: line.unit_of_measure,
        quantity_scaled: line.quantity_scaled,
        unit_price_minor: line.unit_price_minor,

        discount_bps: line.discount_bps,
        tax_bps: line.tax_bps,
      }));

      const calculated = calculateTransaction(lines);

      // Verify that the invoice matches the confirmed order.

      for (const field of Object.keys(calculated.totals)) {
        if (calculated.totals[field] !== order[field]) {
          throw new Error('Sales order totals do not match. Review the order.');
        }
      }

      const result = insert('business_invoices', {
        company_id: companyId,
        sales_order_id: orderId,

        invoice_type: 'invoice',
        status: 'draft',

        ...data,

        customer_name: order.customer_name,
        customer_tin: order.customer_tin,
        billing_address: order.billing_address,

        ...calculated.totals,
      });

      const invoiceId = Number(result.lastInsertRowid);

      for (const line of calculated.lines) {
        insert('business_invoice_lines', {
          company_id: companyId,
          invoice_id: invoiceId,
          ...line,
        });
      }

      const invoice = invoices.get(companyId, invoiceId);

      db.exec('COMMIT');

      return {
        created: true,
        invoice,
      };
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  return {
    findInvoice,
    createFromSalesOrder,
  };
}

module.exports = {
  createSalesInvoiceService,
};
