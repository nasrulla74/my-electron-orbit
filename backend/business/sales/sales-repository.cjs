const { validateOrder, validateLine } = require('./sales-validation.cjs');

const { createSequenceRepository } = require('../sequences/sequence-repository.cjs');

const { calculateTransaction } = require('../calculations/transaction-calculator.cjs');

function createSalesRepository(db) {
  const sequences = createSequenceRepository(db);

  const statuses = ['draft', 'sent', 'confirmed', 'cancelled'];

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

  // Customer information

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

  function getBillingAddress(companyId, customer) {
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

    return (
      [
        address.address_line_1,
        address.address_line_2,
        address.island,
        address.atoll,
        address.postal_code,
        address.country,
      ]
        .filter(Boolean)
        .join(', ') || null
    );
  }

  function customerSnapshot(companyId, customer) {
    return {
      customer_name: customer.legal_name || customer.name,
      customer_tin: customer.tin,
      billing_address: getBillingAddress(companyId, customer),
    };
  }

  // Service catalogue

  function getService(companyId, serviceId) {
    return (
      db
        .prepare(
          `
      SELECT *
      FROM business_services
      WHERE company_id = ?
      AND id = ?
    `,
        )
        .get(companyId, serviceId) || null
    );
  }

  function getServicePrice(companyId, serviceId, currency) {
    const price = db
      .prepare(
        `
      SELECT sale_price_minor
      FROM business_service_prices
      WHERE company_id = ?
      AND service_id = ?
      AND currency = ?
    `,
      )
      .get(companyId, serviceId, currency);

    return price?.sale_price_minor ?? null;
  }

  // Prepare transaction lines

  function prepareLines(companyId, currency, inputLines, existingLines = []) {
    if (!Array.isArray(inputLines)) {
      throw new Error('Invalid sales order lines.');
    }

    if (!inputLines.length || inputLines.length > 1000) {
      throw new Error('Add between 1 and 1000 sales order lines.');
    }

    const lines = inputLines.map((input, index) => {
      const data = validateLine(input);

      const existing = existingLines.find(
        (line) => line.id === input.id && line.service_id === data.service_id,
      );

      if (data.service_id) {
        const service = getService(companyId, data.service_id);

        if (!service) {
          throw new Error('Product or service not found.');
        }

        if (!existing && (service.status !== 'active' || !service.sale_enabled)) {
          throw new Error(`${service.name} is not available for sale.`);
        }

        data.service_code = existing?.service_code ?? service.code;

        data.service_name = data.service_name || existing?.service_name || service.name;

        data.description = data.description ?? existing?.description ?? service.description;

        data.unit_of_measure =
          input.unit_of_measure || existing?.unit_of_measure || service.unit_of_measure;

        if (data.unit_price_minor === null) {
          data.unit_price_minor = getServicePrice(companyId, service.id, currency);
        }
      }

      if (!data.service_name) {
        throw new Error('Line description is required.');
      }

      if (data.unit_price_minor === null) {
        throw new Error(`Enter a ${currency} price for ${data.service_name}.`);
      }

      return {
        position: index + 1,
        ...data,
      };
    });

    return calculateTransaction(lines);
  }

  // Retrieve sales orders

  function get(companyId, orderId) {
    const order = db
      .prepare(
        `
      SELECT *
      FROM business_sales_orders
      WHERE company_id = ?
      AND id = ?
    `,
      )
      .get(companyId, orderId);

    if (!order) return null;

    const lines = db
      .prepare(
        `
      SELECT *
      FROM business_sales_order_lines
      WHERE company_id = ?
      AND order_id = ?
      ORDER BY position ASC
    `,
      )
      .all(companyId, orderId);

    const invoice = db
      .prepare(
        `
  SELECT
    id,
    invoice_number,
    status,
    total_minor,
    currency
  FROM business_invoices
  WHERE company_id = ?
  AND sales_order_id = ?
  AND invoice_type = 'invoice'
  AND status <> 'cancelled'
`,
      )
      .get(companyId, orderId);

    return {
      ...order,
      lines,
      invoice: invoice || null,
    };
  }

  function list(companyId, input = {}) {
    const conditions = ['company_id = ?'];
    const parameters = [companyId];

    const status = input.status || 'all';

    if (status !== 'all') {
      if (!statuses.includes(status)) {
        throw new Error('Invalid sales status.');
      }

      conditions.push('status = ?');
      parameters.push(status);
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
          quotation_number LIKE ?
          OR order_number LIKE ?
          OR customer_name LIKE ?
          OR customer_reference LIKE ?
        )
      `);

      parameters.push(pattern, pattern, pattern, pattern);
    }

    return db
      .prepare(
        `
      SELECT *
      FROM business_sales_orders
      WHERE ${conditions.join(' AND ')}
      ORDER BY order_date DESC, id DESC
    `,
      )
      .all(...parameters);
  }

  // Database helpers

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

  function saveLines(companyId, orderId, lines) {
    for (const line of lines) {
      insert('business_sales_order_lines', {
        company_id: companyId,
        order_id: orderId,
        ...line,
      });
    }
  }

  // Create quotation

  function create(companyId, input) {
    return transaction(() => {
      const customer = getCustomer(companyId, Number(input.customer_id));

      const data = validateOrder({
        currency: customer.currency,
        payment_terms_days: customer.payment_terms_days,
        ...input,
      });

      const calculated = prepareLines(companyId, data.currency, input.lines);

      const quotationNumber = sequences.next(companyId, 'quotation');

      const result = insert('business_sales_orders', {
        company_id: companyId,
        quotation_number: quotationNumber,
        ...data,
        ...customerSnapshot(companyId, customer),
        ...calculated.totals,
      });

      const orderId = Number(result.lastInsertRowid);

      saveLines(companyId, orderId, calculated.lines);

      return get(companyId, orderId);
    });
  }

  // Update draft quotation

  function update(companyId, orderId, input) {
    return transaction(() => {
      const existing = get(companyId, orderId);

      if (!existing) {
        throw new Error('Sales order not found.');
      }

      if (!['draft', 'sent'].includes(existing.status)) {
        throw new Error('Confirmed or cancelled orders cannot be edited.');
      }

      const data = validateOrder({
        ...existing,
        ...input,
      });

      const customer = getCustomer(companyId, data.customer_id);

      if (data.currency !== existing.currency && !Object.hasOwn(input, 'lines')) {
        throw new Error('Review all line prices before changing currency.');
      }

      const calculated = prepareLines(
        companyId,
        data.currency,
        input.lines ?? existing.lines,
        existing.lines,
      );

      const record = {
        ...data,
        ...customerSnapshot(companyId, customer),
        ...calculated.totals,
        status: 'draft',
      };

      const fields = Object.keys(record);

      db.prepare(
        `
        UPDATE business_sales_orders
        SET
          ${fields.map((field) => `${field} = ?`).join(', ')},
          updated_at = CURRENT_TIMESTAMP
        WHERE company_id = ?
        AND id = ?
      `,
      ).run(...Object.values(record), companyId, orderId);

      db.prepare(
        `
        DELETE FROM business_sales_order_lines
        WHERE company_id = ?
        AND order_id = ?
      `,
      ).run(companyId, orderId);

      saveLines(companyId, orderId, calculated.lines);

      return get(companyId, orderId);
    });
  }

  // Mark quotation as sent

  function markSent(companyId, orderId) {
    return transaction(() => {
      const order = get(companyId, orderId);

      if (!order || order.status !== 'draft') {
        throw new Error('Select a draft quotation.');
      }

      db.prepare(
        `
        UPDATE business_sales_orders
        SET
          status = 'sent',
          updated_at = CURRENT_TIMESTAMP
        WHERE company_id = ?
        AND id = ?
      `,
      ).run(companyId, orderId);

      return get(companyId, orderId);
    });
  }

  // Confirm quotation

  function confirm(companyId, orderId) {
    return transaction(() => {
      const order = get(companyId, orderId);

      if (!order) {
        throw new Error('Quotation not found.');
      }

      if (!['draft', 'sent'].includes(order.status)) {
        throw new Error('Quotation cannot be confirmed.');
      }

      getCustomer(companyId, order.customer_id);

      if (!order.lines.length) {
        throw new Error('Add at least one sales order line.');
      }

      const orderNumber = sequences.next(companyId, 'sale');

      db.prepare(
        `
        UPDATE business_sales_orders
        SET
          order_number = ?,
          status = 'confirmed',
          confirmed_at = CURRENT_TIMESTAMP,
          updated_at = CURRENT_TIMESTAMP
        WHERE company_id = ?
        AND id = ?
      `,
      ).run(orderNumber, companyId, orderId);

      return get(companyId, orderId);
    });
  }

  // Cancel quotation or order

  function cancel(companyId, orderId) {
    return transaction(() => {
      const order = get(companyId, orderId);

      if (!order || order.status === 'cancelled') {
        throw new Error('Sales order cannot be cancelled.');
      }
      const activeInvoice = db
        .prepare(
          `
  SELECT id
  FROM business_invoices
  WHERE company_id = ?
  AND sales_order_id = ?
  AND status <> 'cancelled'
  LIMIT 1
`,
        )
        .get(companyId, orderId);

      if (activeInvoice) {
        throw new Error('This sales order has an active invoice and cannot be cancelled.');
      }
      db.prepare(
        `
        UPDATE business_sales_orders
        SET
          status = 'cancelled',
          cancelled_at = CURRENT_TIMESTAMP,
          updated_at = CURRENT_TIMESTAMP
        WHERE company_id = ?
        AND id = ?
      `,
      ).run(companyId, orderId);

      return get(companyId, orderId);
    });
  }

  return {
    list,
    get,
    create,
    update,
    markSent,
    confirm,
    cancel,
  };
}

module.exports = {
  createSalesRepository,
};
