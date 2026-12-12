const addressTypes = ['registered', 'billing', 'delivery', 'branch', 'other'];

function createAddressRepository(db) {
  function verifyCustomer(companyId, customerId) {
    const customer = db
      .prepare(
        `
      SELECT id
      FROM business_customers
      WHERE company_id = ?
      AND id = ?
    `,
      )
      .get(companyId, customerId);

    if (!customer) {
      throw new Error('Customer not found.');
    }
  }

  function validate(input = {}) {
    function optional(value, max = 250) {
      return (
        String(value ?? '')
          .trim()
          .slice(0, max) || null
      );
    }

    const addressType = input.address_type || 'registered';

    if (!addressTypes.includes(addressType)) {
      throw new Error('Invalid address type.');
    }

    const label = optional(input.label);
    const addressLine = optional(input.address_line_1);

    if (!label) {
      throw new Error('Address label is required.');
    }

    if (!addressLine) {
      throw new Error('Address line 1 is required.');
    }

    return {
      address_type: addressType,
      label,
      address_line_1: addressLine,
      address_line_2: optional(input.address_line_2),
      island: optional(input.island),
      atoll: optional(input.atoll),
      postal_code: optional(input.postal_code),
      country: optional(input.country) || 'Maldives',

      is_default: input.is_default === true || input.is_default === 1 ? 1 : 0,

      notes: optional(input.notes, 10000),
    };
  }

  function list(companyId, customerId) {
    verifyCustomer(companyId, customerId);

    return db
      .prepare(
        `
      SELECT *
      FROM business_customer_addresses
      WHERE company_id = ?
      AND customer_id = ?
      ORDER BY
        address_type ASC,
        is_default DESC,
        label COLLATE NOCASE ASC
    `,
      )
      .all(companyId, customerId);
  }

  function get(companyId, customerId, addressId) {
    return (
      db
        .prepare(
          `
      SELECT *
      FROM business_customer_addresses
      WHERE company_id = ?
      AND customer_id = ?
      AND id = ?
    `,
        )
        .get(companyId, customerId, addressId) || null
    );
  }

  function clearDefault(companyId, customerId, type) {
    db.prepare(
      `
      UPDATE business_customer_addresses
      SET
        is_default = 0,
        updated_at = CURRENT_TIMESTAMP
      WHERE company_id = ?
      AND customer_id = ?
      AND address_type = ?
      AND is_default = 1
    `,
    ).run(companyId, customerId, type);
  }

  function create(companyId, customerId, input) {
    const data = validate(input);

    db.exec('BEGIN IMMEDIATE');

    try {
      verifyCustomer(companyId, customerId);

      if (data.is_default) {
        clearDefault(companyId, customerId, data.address_type);
      }

      const record = {
        company_id: companyId,
        customer_id: customerId,
        ...data,
      };

      const fields = Object.keys(record);

      const result = db
        .prepare(
          `
        INSERT INTO business_customer_addresses (
          ${fields.join(', ')}
        )
        VALUES (
          ${fields.map(() => '?').join(', ')}
        )
      `,
        )
        .run(...Object.values(record));

      const address = get(companyId, customerId, Number(result.lastInsertRowid));

      db.exec('COMMIT');

      return address;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  function update(companyId, customerId, addressId, input) {
    db.exec('BEGIN IMMEDIATE');

    try {
      const existing = get(companyId, customerId, addressId);

      if (!existing) {
        throw new Error('Address not found.');
      }

      const data = validate({
        ...existing,
        ...input,
      });

      if (data.is_default) {
        clearDefault(companyId, customerId, data.address_type);
      }

      const fields = Object.keys(data);

      db.prepare(
        `
        UPDATE business_customer_addresses
        SET
          ${fields.map((field) => `${field} = ?`).join(', ')},
          updated_at = CURRENT_TIMESTAMP
        WHERE company_id = ?
        AND customer_id = ?
        AND id = ?
      `,
      ).run(...Object.values(data), companyId, customerId, addressId);

      const address = get(companyId, customerId, addressId);

      db.exec('COMMIT');

      return address;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  function setDefault(companyId, customerId, addressId) {
    return update(companyId, customerId, addressId, { is_default: 1 });
  }

  function remove(companyId, customerId, addressId) {
    const result = db
      .prepare(
        `
      DELETE FROM business_customer_addresses
      WHERE company_id = ?
      AND customer_id = ?
      AND id = ?
    `,
      )
      .run(companyId, customerId, addressId);

    if (!result.changes) {
      throw new Error('Address not found.');
    }

    return { success: true };
  }

  return {
    list,
    get,
    create,
    update,
    setDefault,
    remove,
  };
}

module.exports = {
  createAddressRepository,
};
