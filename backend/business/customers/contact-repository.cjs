function createContactRepository(db) {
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

    const name = optional(input.name, 200);

    if (!name) {
      throw new Error('Contact name is required.');
    }

    const email = optional(input.email);

    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new Error('Invalid email address.');
    }

    return {
      name,
      designation: optional(input.designation),
      department: optional(input.department),
      email,
      phone: optional(input.phone),
      mobile: optional(input.mobile),
      is_primary: input.is_primary === true || input.is_primary === 1 ? 1 : 0,
      notes: optional(input.notes, 10000),
    };
  }

  function list(companyId, customerId) {
    verifyCustomer(companyId, customerId);

    return db
      .prepare(
        `
      SELECT *
      FROM business_customer_contacts
      WHERE company_id = ?
      AND customer_id = ?
      ORDER BY is_primary DESC, name COLLATE NOCASE
    `,
      )
      .all(companyId, customerId);
  }

  function get(companyId, customerId, contactId) {
    return (
      db
        .prepare(
          `
      SELECT *
      FROM business_customer_contacts
      WHERE company_id = ?
      AND customer_id = ?
      AND id = ?
    `,
        )
        .get(companyId, customerId, contactId) || null
    );
  }

  function clearPrimary(companyId, customerId) {
    db.prepare(
      `
      UPDATE business_customer_contacts
      SET
        is_primary = 0,
        updated_at = CURRENT_TIMESTAMP
      WHERE company_id = ?
      AND customer_id = ?
      AND is_primary = 1
    `,
    ).run(companyId, customerId);
  }

  function create(companyId, customerId, input) {
    const data = validate(input);

    db.exec('BEGIN IMMEDIATE');

    try {
      verifyCustomer(companyId, customerId);

      if (data.is_primary) {
        clearPrimary(companyId, customerId);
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
        INSERT INTO business_customer_contacts (
          ${fields.join(', ')}
        )
        VALUES (
          ${fields.map(() => '?').join(', ')}
        )
      `,
        )
        .run(...Object.values(record));

      const contact = get(companyId, customerId, Number(result.lastInsertRowid));

      db.exec('COMMIT');

      return contact;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  function update(companyId, customerId, contactId, input) {
    db.exec('BEGIN IMMEDIATE');

    try {
      const existing = get(companyId, customerId, contactId);

      if (!existing) {
        throw new Error('Contact not found.');
      }

      const data = validate({
        ...existing,
        ...input,
      });

      if (data.is_primary) {
        clearPrimary(companyId, customerId);
      }

      const fields = Object.keys(data);

      db.prepare(
        `
        UPDATE business_customer_contacts
        SET
          ${fields.map((field) => `${field} = ?`).join(', ')},
          updated_at = CURRENT_TIMESTAMP
        WHERE company_id = ?
        AND customer_id = ?
        AND id = ?
      `,
      ).run(...Object.values(data), companyId, customerId, contactId);

      const contact = get(companyId, customerId, contactId);

      db.exec('COMMIT');

      return contact;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  function setPrimary(companyId, customerId, contactId) {
    return update(companyId, customerId, contactId, { is_primary: 1 });
  }

  function remove(companyId, customerId, contactId) {
    const result = db
      .prepare(
        `
      DELETE FROM business_customer_contacts
      WHERE company_id = ?
      AND customer_id = ?
      AND id = ?
    `,
      )
      .run(companyId, customerId, contactId);

    if (!result.changes) {
      throw new Error('Contact not found.');
    }

    return { success: true };
  }

  return {
    list,
    get,
    create,
    update,
    setPrimary,
    remove,
  };
}

module.exports = {
  createContactRepository,
};
