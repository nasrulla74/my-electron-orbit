const accountTypes = [
  'receivable',
  'payable',
  'bank',
  'cash',
  'asset',
  'liability',
  'equity',
  'income',
  'expense',
  'tax_payable',
];

function createAccountRepository(db) {
  function get(companyId, accountId) {
    return (
      db
        .prepare(
          `
      SELECT *
      FROM business_accounts
      WHERE company_id = ?
      AND id = ?
    `,
        )
        .get(companyId, accountId) || null
    );
  }

  function getByCode(companyId, code) {
    return (
      db
        .prepare(
          `
      SELECT *
      FROM business_accounts
      WHERE company_id = ?
      AND code = ?
    `,
        )
        .get(companyId, code) || null
    );
  }

  function list(companyId, input = {}) {
    const conditions = ['company_id = ?'];
    const parameters = [companyId];

    const status = input.status || 'active';

    if (!['active', 'archived', 'all'].includes(status)) {
      throw new Error('Invalid account status.');
    }

    if (status !== 'all') {
      conditions.push('status = ?');
      parameters.push(status);
    }

    if (input.account_type) {
      if (!accountTypes.includes(input.account_type)) {
        throw new Error('Invalid account type.');
      }

      conditions.push('account_type = ?');
      parameters.push(input.account_type);
    }

    const search = String(input.search ?? '').trim();

    if (search) {
      conditions.push('(code LIKE ? OR name LIKE ?)');

      parameters.push(`%${search}%`, `%${search}%`);
    }

    return db
      .prepare(
        `
      SELECT *
      FROM business_accounts
      WHERE ${conditions.join(' AND ')}
      ORDER BY code ASC
    `,
      )
      .all(...parameters);
  }

  function validate(input) {
    const code = String(input.code ?? '').trim();
    const name = String(input.name ?? '').trim();

    if (!/^[A-Z0-9.-]{1,20}$/i.test(code)) {
      throw new Error('Invalid account code.');
    }

    if (!name || name.length > 200) {
      throw new Error('Enter a valid account name.');
    }

    if (!accountTypes.includes(input.account_type)) {
      throw new Error('Invalid account type.');
    }

    return {
      code: code.toUpperCase(),
      name,
      account_type: input.account_type,
      reconcile:
        ['receivable', 'payable'].includes(input.account_type) ||
        input.reconcile === true ||
        input.reconcile === 1
          ? 1
          : 0,
    };
  }

  function create(companyId, input) {
    const data = validate(input);

    const result = db
      .prepare(
        `
      INSERT INTO business_accounts (
        company_id,
        code,
        name,
        account_type,
        reconcile
      )
      VALUES (?, ?, ?, ?, ?)
    `,
      )
      .run(companyId, data.code, data.name, data.account_type, data.reconcile);

    return get(companyId, Number(result.lastInsertRowid));
  }

  function update(companyId, accountId, input) {
    const existing = get(companyId, accountId);

    if (!existing) {
      throw new Error('Account not found.');
    }

    const data = validate({
      ...existing,
      ...input,
    });

    const used = db
      .prepare(
        `
      SELECT id
      FROM business_journal_lines
      WHERE company_id = ?
      AND account_id = ?
      LIMIT 1
    `,
      )
      .get(companyId, accountId);

    if (used && data.account_type !== existing.account_type) {
      throw new Error('Cannot change the type of an account with journal entries.');
    }

    const configured = db
      .prepare(
        `
      SELECT company_id
      FROM business_accounting_settings
      WHERE company_id = ?
      AND (
        receivable_account_id = ?
        OR sales_income_account_id = ?
        OR tax_payable_account_id = ?
      )
    `,
      )
      .get(companyId, accountId, accountId, accountId);

    if (configured && data.account_type !== existing.account_type) {
      throw new Error('Cannot change the type of a configured default account.');
    }

    db.prepare(
      `
      UPDATE business_accounts
      SET
        code = ?,
        name = ?,
        account_type = ?,
        reconcile = ?,
        updated_at = CURRENT_TIMESTAMP
      WHERE company_id = ?
      AND id = ?
    `,
    ).run(data.code, data.name, data.account_type, data.reconcile, companyId, accountId);

    return get(companyId, accountId);
  }

  return {
    get,
    getByCode,
    list,
    create,
    update,
  };
}

module.exports = {
  createAccountRepository,
  accountTypes,
};
