const { validateCategory } = require('./service-validation.cjs');

function createCategoryRepository(db) {
  function get(companyId, categoryId) {
    return (
      db
        .prepare(
          `
      SELECT *
      FROM business_service_categories
      WHERE company_id = ?
      AND id = ?
    `,
        )
        .get(companyId, categoryId) || null
    );
  }

  function list(companyId, status = 'active') {
    if (!['active', 'archived', 'all'].includes(status)) {
      throw new Error('Invalid category status.');
    }

    return db
      .prepare(
        `
      SELECT *
      FROM business_service_categories
      WHERE company_id = ?
      AND (? = 'all' OR status = ?)
      ORDER BY name COLLATE NOCASE
    `,
      )
      .all(companyId, status, status);
  }

  function create(companyId, input) {
    const data = validateCategory(input);

    const result = db
      .prepare(
        `
      INSERT INTO business_service_categories (
        company_id,
        name,
        description
      )
      VALUES (?, ?, ?)
    `,
      )
      .run(companyId, data.name, data.description);

    return get(companyId, Number(result.lastInsertRowid));
  }

  function update(companyId, categoryId, input) {
    const existing = get(companyId, categoryId);

    if (!existing) {
      throw new Error('Category not found.');
    }

    const data = validateCategory({
      ...existing,
      ...input,
    });

    db.prepare(
      `
      UPDATE business_service_categories
      SET
        name = ?,
        description = ?,
        updated_at = CURRENT_TIMESTAMP
      WHERE company_id = ?
      AND id = ?
    `,
    ).run(data.name, data.description, companyId, categoryId);

    return get(companyId, categoryId);
  }

  function changeStatus(companyId, categoryId, status) {
    if (!['active', 'archived'].includes(status)) {
      throw new Error('Invalid category status.');
    }

    const result = db
      .prepare(
        `
      UPDATE business_service_categories
      SET
        status = ?,
        updated_at = CURRENT_TIMESTAMP
      WHERE company_id = ?
      AND id = ?
    `,
      )
      .run(status, companyId, categoryId);

    if (!result.changes) {
      throw new Error('Category not found.');
    }

    return get(companyId, categoryId);
  }

  return {
    get,
    list,
    create,
    update,
    changeStatus,
  };
}

module.exports = {
  createCategoryRepository,
};
