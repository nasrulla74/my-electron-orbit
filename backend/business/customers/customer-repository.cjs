const { validateCustomer } = require('./customer-validation.cjs');

const { createSequenceRepository } = require('../sequences/sequence-repository.cjs');

function createCustomerRepository(db) {
  const sequences = createSequenceRepository(db);

  function get(companyId, customerId) {
    return (
      db
        .prepare(
          `
      SELECT *
      FROM business_customers
      WHERE company_id = ?
      AND id = ?
    `,
        )
        .get(companyId, customerId) || null
    );
  }

  function list(companyId, input = {}) {
    const search = String(input.search ?? '').trim();
    const status = input.status || 'active';

    const conditions = ['company_id = ?'];
    const parameters = [companyId];

    if (status !== 'all') {
      if (!['active', 'inactive', 'archived'].includes(status)) {
        throw new Error('Invalid customer status.');
      }

      conditions.push('status = ?');
      parameters.push(status);
    }

    if (search) {
      conditions.push(`
        (
          name LIKE ?
          OR customer_number LIKE ?
          OR email LIKE ?
          OR phone LIKE ?
          OR tin LIKE ?
        )
      `);

      const pattern = `%${search}%`;

      parameters.push(pattern, pattern, pattern, pattern, pattern);
    }

    return db
      .prepare(
        `
      SELECT *
      FROM business_customers
      WHERE ${conditions.join(' AND ')}
      ORDER BY name COLLATE NOCASE ASC, id ASC
    `,
      )
      .all(...parameters);
  }

  function create(companyId, input) {
    const data = validateCustomer(input);

    db.exec('BEGIN IMMEDIATE');

    try {
      const customerNumber = sequences.next(companyId, 'customer');

      const record = {
        company_id: companyId,
        customer_number: customerNumber,
        ...data,
      };

      const fields = Object.keys(record);
      const values = Object.values(record);

      const result = db
        .prepare(
          `
        INSERT INTO business_customers (
          ${fields.join(', ')}
        )
        VALUES (
          ${fields.map(() => '?').join(', ')}
        )
      `,
        )
        .run(...values);

      const customer = get(companyId, Number(result.lastInsertRowid));

      db.exec('COMMIT');

      return customer;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  function update(companyId, customerId, input) {
    const existing = get(companyId, customerId);

    if (!existing) {
      throw new Error('Customer not found.');
    }

    const data = validateCustomer({
      ...existing,
      ...input,
    });

    const fields = Object.keys(data);
    const values = Object.values(data);

    db.prepare(
      `
      UPDATE business_customers
      SET
        ${fields.map((field) => `${field} = ?`).join(', ')},
        updated_at = CURRENT_TIMESTAMP
      WHERE company_id = ?
      AND id = ?
    `,
    ).run(...values, companyId, customerId);

    return get(companyId, customerId);
  }

  function changeStatus(companyId, customerId, status) {
    if (!['active', 'inactive', 'archived'].includes(status)) {
      throw new Error('Invalid customer status.');
    }

    const result = db
      .prepare(
        `
      UPDATE business_customers
      SET
        status = ?,
        updated_at = CURRENT_TIMESTAMP
      WHERE company_id = ?
      AND id = ?
    `,
      )
      .run(status, companyId, customerId);

    if (!result.changes) {
      throw new Error('Customer not found.');
    }

    return get(companyId, customerId);
  }

  function archive(companyId, customerId) {
    return changeStatus(companyId, customerId, 'archived');
  }

  function restore(companyId, customerId) {
    return changeStatus(companyId, customerId, 'active');
  }

  return {
    list,
    get,
    create,
    update,
    changeStatus,
    archive,
    restore,
  };
}

module.exports = {
  createCustomerRepository,
};
