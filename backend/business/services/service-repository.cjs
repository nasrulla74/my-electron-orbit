const { validateService, validatePrice } = require('./service-validation.cjs');

const { createCategoryRepository } = require('./category-repository.cjs');

function createServiceRepository(db) {
  const categories = createCategoryRepository(db);

  function verifyCategory(companyId, categoryId) {
    if (categoryId === null) return;

    const category = categories.get(companyId, categoryId);

    if (!category || category.status !== 'active') {
      throw new Error('Active category not found.');
    }
  }

  function get(companyId, serviceId) {
    return (
      db
        .prepare(
          `
      SELECT
        s.*,
        c.name AS category_name
      FROM business_services s

      LEFT JOIN business_service_categories c
        ON c.id = s.category_id
        AND c.company_id = s.company_id

      WHERE s.company_id = ?
      AND s.id = ?
    `,
        )
        .get(companyId, serviceId) || null
    );
  }

  function prices(companyId, serviceId) {
    if (!get(companyId, serviceId)) {
      throw new Error('Service not found.');
    }

    return db
      .prepare(
        `
      SELECT *
      FROM business_service_prices
      WHERE company_id = ?
      AND service_id = ?
      ORDER BY currency
    `,
      )
      .all(companyId, serviceId);
  }

  function list(companyId, input = {}) {
    const conditions = ['s.company_id = ?'];
    const parameters = [companyId];

    const status = input.status || 'active';
    const search = String(input.search ?? '').trim();

    if (!['active', 'archived', 'all'].includes(status)) {
      throw new Error('Invalid service status.');
    }

    if (status !== 'all') {
      conditions.push('s.status = ?');
      parameters.push(status);
    }

    if (input.item_type && input.item_type !== 'all') {
      if (!['service', 'product'].includes(input.item_type)) {
        throw new Error('Invalid item type.');
      }

      conditions.push('s.item_type = ?');
      parameters.push(input.item_type);
    }

    if (input.category_id) {
      conditions.push('s.category_id = ?');
      parameters.push(Number(input.category_id));
    }

    if (input.sale_enabled === true) {
      conditions.push('s.sale_enabled = 1');
    }

    if (search) {
      conditions.push(`
        (
          s.name LIKE ?
          OR s.code LIKE ?
          OR s.description LIKE ?
        )
      `);

      const pattern = `%${search}%`;

      parameters.push(pattern, pattern, pattern);
    }

    return db
      .prepare(
        `
      SELECT
        s.*,
        c.name AS category_name,

        (
          SELECT p.sale_price_minor
          FROM business_service_prices p
          WHERE p.company_id = s.company_id
          AND p.service_id = s.id
          AND p.currency = 'MVR'
        ) AS mvr_price_minor,

        (
          SELECT p.sale_price_minor
          FROM business_service_prices p
          WHERE p.company_id = s.company_id
          AND p.service_id = s.id
          AND p.currency = 'USD'
        ) AS usd_price_minor

      FROM business_services s

      LEFT JOIN business_service_categories c
        ON c.id = s.category_id
        AND c.company_id = s.company_id

      WHERE ${conditions.join(' AND ')}

      ORDER BY s.name COLLATE NOCASE, s.id
    `,
      )
      .all(...parameters);
  }

  function setPrice(companyId, serviceId, currency, value) {
    if (!get(companyId, serviceId)) {
      throw new Error('Service not found.');
    }

    const amount = validatePrice(currency, value);

    db.prepare(
      `
      INSERT INTO business_service_prices (
        company_id,
        service_id,
        currency,
        sale_price_minor
      )
      VALUES (?, ?, ?, ?)

      ON CONFLICT (company_id, service_id, currency)
      DO UPDATE SET
        sale_price_minor = excluded.sale_price_minor,
        updated_at = CURRENT_TIMESTAMP
    `,
    ).run(companyId, serviceId, currency, amount);

    return prices(companyId, serviceId);
  }

  function savePrices(companyId, serviceId, input) {
    for (const currency of ['MVR', 'USD']) {
      const field = `${currency.toLowerCase()}_price_minor`;

      if (!Object.hasOwn(input, field)) continue;

      const value = input[field];

      if (value === null || value === '') {
        db.prepare(
          `
          DELETE FROM business_service_prices
          WHERE company_id = ?
          AND service_id = ?
          AND currency = ?
        `,
        ).run(companyId, serviceId, currency);
      } else {
        setPrice(companyId, serviceId, currency, value);
      }
    }
  }

  function create(companyId, input) {
    const data = validateService(input);

    db.exec('BEGIN IMMEDIATE');

    try {
      verifyCategory(companyId, data.category_id);

      const record = {
        company_id: companyId,
        ...data,
      };

      const fields = Object.keys(record);

      const result = db
        .prepare(
          `
        INSERT INTO business_services (
          ${fields.join(', ')}
        )
        VALUES (
          ${fields.map(() => '?').join(', ')}
        )
      `,
        )
        .run(...Object.values(record));

      const serviceId = Number(result.lastInsertRowid);

      savePrices(companyId, serviceId, input);

      const service = {
        ...get(companyId, serviceId),
        prices: prices(companyId, serviceId),
      };

      db.exec('COMMIT');

      return service;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  function update(companyId, serviceId, input) {
    db.exec('BEGIN IMMEDIATE');

    try {
      const existing = get(companyId, serviceId);

      if (!existing) {
        throw new Error('Service not found.');
      }

      const data = validateService({
        ...existing,
        ...input,
      });

      if (data.category_id !== existing.category_id) {
        verifyCategory(companyId, data.category_id);
      }

      const fields = Object.keys(data);

      db.prepare(
        `
        UPDATE business_services
        SET
          ${fields.map((field) => `${field} = ?`).join(', ')},
          updated_at = CURRENT_TIMESTAMP

        WHERE company_id = ?
        AND id = ?
      `,
      ).run(...Object.values(data), companyId, serviceId);

      savePrices(companyId, serviceId, input);

      const service = {
        ...get(companyId, serviceId),
        prices: prices(companyId, serviceId),
      };

      db.exec('COMMIT');

      return service;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  function changeStatus(companyId, serviceId, status) {
    if (!['active', 'archived'].includes(status)) {
      throw new Error('Invalid service status.');
    }

    const result = db
      .prepare(
        `
      UPDATE business_services

      SET
        status = ?,
        updated_at = CURRENT_TIMESTAMP

      WHERE company_id = ?
      AND id = ?
    `,
      )
      .run(status, companyId, serviceId);

    if (!result.changes) {
      throw new Error('Service not found.');
    }

    return get(companyId, serviceId);
  }

  return {
    get,
    list,
    create,
    update,
    prices,
    setPrice,
    changeStatus,
  };
}

module.exports = {
  createServiceRepository,
};
