const journalTypes = ['sale', 'purchase', 'bank', 'cash', 'general'];

function createJournalRepository(db) {
  function get(companyId, journalId) {
    return (
      db
        .prepare(
          `
      SELECT
        j.*,
        a.code AS default_account_code,
        a.name AS default_account_name
      FROM business_journals j

      LEFT JOIN business_accounts a
        ON a.company_id = j.company_id
        AND a.id = j.default_account_id

      WHERE j.company_id = ?
      AND j.id = ?
    `,
        )
        .get(companyId, journalId) || null
    );
  }

  function list(companyId, input = {}) {
    const conditions = ['j.company_id = ?'];
    const parameters = [companyId];

    const status = input.status || 'active';

    if (!['active', 'archived', 'all'].includes(status)) {
      throw new Error('Invalid journal status.');
    }

    if (status !== 'all') {
      conditions.push('j.status = ?');
      parameters.push(status);
    }

    if (input.journal_type && input.journal_type !== 'all') {
      if (!journalTypes.includes(input.journal_type)) {
        throw new Error('Invalid journal type.');
      }

      conditions.push('j.journal_type = ?');
      parameters.push(input.journal_type);
    }

    return db
      .prepare(
        `
      SELECT
        j.*,
        a.code AS default_account_code,
        a.name AS default_account_name

      FROM business_journals j

      LEFT JOIN business_accounts a
        ON a.company_id = j.company_id
        AND a.id = j.default_account_id

      WHERE ${conditions.join(' AND ')}

      ORDER BY j.name COLLATE NOCASE
    `,
      )
      .all(...parameters);
  }

  function validate(companyId, input) {
    const code = String(input.code ?? '')
      .trim()
      .toUpperCase();

    const name = String(input.name ?? '').trim();

    const journalType = input.journal_type;

    if (!/^[A-Z0-9-]{1,20}$/.test(code)) {
      throw new Error('Invalid journal code.');
    }

    if (!name || name.length > 200) {
      throw new Error('Enter a valid journal name.');
    }

    if (!journalTypes.includes(journalType)) {
      throw new Error('Invalid journal type.');
    }

    const prefix =
      journalType === 'sale'
        ? String(input.invoice_prefix || code)
            .trim()
            .toUpperCase()
        : null;

    if (prefix && !/^[A-Z0-9-]{1,20}$/.test(prefix)) {
      throw new Error('Invalid invoice prefix.');
    }

    const currency = input.currency || null;

    if (currency && !['MVR', 'USD'].includes(currency)) {
      throw new Error('Invalid currency.');
    }

    const accountId = input.default_account_id ? Number(input.default_account_id) : null;

    const expectedTypes = {
      sale: 'income',
      bank: 'bank',
      cash: 'cash',
    };

    const expectedType = expectedTypes[journalType];

    if (expectedType && !accountId) {
      throw new Error('Select a default account.');
    }

    if (accountId) {
      if (!Number.isSafeInteger(accountId) || accountId <= 0) {
        throw new Error('Invalid account.');
      }

      const account = db
        .prepare(
          `
        SELECT *
        FROM business_accounts
        WHERE company_id = ?
        AND id = ?
        AND status = 'active'
      `,
        )
        .get(companyId, accountId);

      if (!account) {
        throw new Error('Default account not found.');
      }

      if (expectedType && account.account_type !== expectedType) {
        throw new Error(`Select an account of type ${expectedType}.`);
      }
    }

    return {
      code,
      name,
      journal_type: journalType,
      invoice_prefix: prefix,
      default_account_id: accountId,
      currency,
    };
  }

  function verifyPrefix(companyId, prefix, journalId = 0) {
    if (!prefix) return;

    const duplicate = db
      .prepare(
        `
      SELECT id
      FROM business_journals
      WHERE company_id = ?
      AND invoice_prefix = ?
      AND id <> ?
    `,
      )
      .get(companyId, prefix, journalId);

    if (duplicate) {
      throw new Error('Invoice prefix already exists.');
    }
  }

  function create(companyId, input) {
    const data = validate(companyId, input);

    verifyPrefix(companyId, data.invoice_prefix);

    const result = db
      .prepare(
        `
      INSERT INTO business_journals (
        company_id,
        code,
        name,
        journal_type,
        invoice_prefix,
        default_account_id,
        currency
      )
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `,
      )
      .run(companyId, ...Object.values(data));

    return get(companyId, Number(result.lastInsertRowid));
  }

  function update(companyId, journalId, input) {
    const existing = get(companyId, journalId);

    if (!existing) {
      throw new Error('Journal not found.');
    }

    const data = validate(companyId, {
      ...existing,
      ...input,
    });

    verifyPrefix(companyId, data.invoice_prefix, journalId);

    const used = db
      .prepare(
        `
      SELECT id
      FROM business_journal_entries
      WHERE company_id = ?
      AND journal_id = ?
      LIMIT 1
    `,
      )
      .get(companyId, journalId);

    const sequenceUsed = db
      .prepare(
        `
      SELECT journal_id
      FROM business_journal_sequences
      WHERE company_id = ?
      AND journal_id = ?
      AND last_number > 0
      LIMIT 1
    `,
      )
      .get(companyId, journalId);

    if (used || sequenceUsed) {
      if (
        data.journal_type !== existing.journal_type ||
        data.invoice_prefix !== existing.invoice_prefix ||
        data.code !== existing.code ||
        data.currency !== existing.currency
      ) {
        throw new Error('Cannot change journal identity after use.');
      }
    }

    const configured = db
      .prepare(
        `
      SELECT company_id
      FROM business_accounting_settings
      WHERE company_id = ?
      AND sales_journal_id = ?
    `,
      )
      .get(companyId, journalId);

    if (configured && data.journal_type !== 'sale') {
      throw new Error('The default sales journal must remain a sales journal.');
    }

    db.prepare(
      `
      UPDATE business_journals
      SET
        code = ?,
        name = ?,
        journal_type = ?,
        invoice_prefix = ?,
        default_account_id = ?,
        currency = ?,
        updated_at = CURRENT_TIMESTAMP

      WHERE company_id = ?
      AND id = ?
    `,
    ).run(...Object.values(data), companyId, journalId);

    return get(companyId, journalId);
  }

  return {
    get,
    list,
    create,
    update,
  };
}

module.exports = {
  createJournalRepository,
  journalTypes,
};
