function createCompanyRepository(db) {
  function get(ownerId) {
    return db
      .prepare(
        `
      SELECT *
      FROM business_companies
      WHERE owner_id = ?
    `,
      )
      .get(ownerId);
  }

  function initialize(ownerId) {
    db.prepare(
      `
      INSERT INTO business_companies (
        owner_id,
        name,
        country,
        currency,
        timezone
      )
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(owner_id) DO NOTHING
    `,
    ).run(ownerId, 'APPEUL HOLDINGS PVT. LTD.', 'Maldives', 'MVR', 'Indian/Maldives');

    return get(ownerId);
  }

  function update(ownerId, input) {
    initialize(ownerId);

    const name = String(input.name ?? '').trim();

    if (!name || name.length > 200) {
      throw new Error('Enter a valid company name.');
    }

    function optional(value) {
      return (
        String(value ?? '')
          .trim()
          .slice(0, 500) || null
      );
    }

    db.prepare(
      `
      UPDATE business_companies
      SET
        name = ?,
        registration_number = ?,
        tin = ?,
        email = ?,
        phone = ?,
        website = ?,
        address = ?,
        updated_at = CURRENT_TIMESTAMP
      WHERE owner_id = ?
    `,
    ).run(
      name,
      optional(input.registration_number),
      optional(input.tin),
      optional(input.email),
      optional(input.phone),
      optional(input.website),
      optional(input.address),
      ownerId,
    );

    return get(ownerId);
  }

  return {
    get,
    initialize,
    update,
  };
}

module.exports = {
  createCompanyRepository,
};
