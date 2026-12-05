const { validateEntry, validateEntryLines } = require('./journal-entry-validation.cjs');

const { createJournalSequence } = require('./journal-sequence.cjs');

function createJournalEntryRepository(db) {
  const sequences = createJournalSequence(db);

  function get(companyId, entryId) {
    const entry = db
      .prepare(
        `
      SELECT
        e.*,
        j.code AS journal_code,
        j.name AS journal_name

      FROM business_journal_entries e

      JOIN business_journals j
        ON j.company_id = e.company_id
        AND j.id = e.journal_id

      WHERE e.company_id = ?
      AND e.id = ?
    `,
      )
      .get(companyId, entryId);

    if (!entry) return null;

    const lines = db
      .prepare(
        `
      SELECT
        l.*,
        a.code AS account_code,
        a.name AS account_name,
        a.account_type,
        c.name AS customer_name

      FROM business_journal_lines l

      JOIN business_accounts a
        ON a.company_id = l.company_id
        AND a.id = l.account_id

      LEFT JOIN business_customers c
        ON c.company_id = l.company_id
        AND c.id = l.customer_id

      WHERE l.company_id = ?
      AND l.entry_id = ?

      ORDER BY l.id
    `,
      )
      .all(companyId, entryId);

    return {
      ...entry,
      lines,
    };
  }

  function findBySource(companyId, sourceType, sourceId) {
    const entry = db
      .prepare(
        `
      SELECT id
      FROM business_journal_entries
      WHERE company_id = ?
      AND source_type = ?
      AND source_id = ?
    `,
      )
      .get(companyId, sourceType, sourceId);

    return entry ? get(companyId, entry.id) : null;
  }

  function list(companyId, input = {}) {
    const conditions = ['e.company_id = ?'];
    const parameters = [companyId];

    if (input.journal_id) {
      conditions.push('e.journal_id = ?');
      parameters.push(Number(input.journal_id));
    }

    if (input.source_type) {
      conditions.push('e.source_type = ?');
      parameters.push(input.source_type);
    }

    if (input.date_from) {
      conditions.push('e.entry_date >= ?');
      parameters.push(input.date_from);
    }

    if (input.date_to) {
      conditions.push('e.entry_date <= ?');
      parameters.push(input.date_to);
    }

    const search = String(input.search ?? '').trim();

    if (search) {
      conditions.push(`
        (
          e.entry_number LIKE ?
          OR e.reference LIKE ?
          OR e.description LIKE ?
        )
      `);

      const pattern = `%${search}%`;

      parameters.push(pattern, pattern, pattern);
    }

    return db
      .prepare(
        `
      SELECT
        e.*,
        j.code AS journal_code,
        j.name AS journal_name,

        (
          SELECT COALESCE(SUM(l.debit_minor), 0)
          FROM business_journal_lines l
          WHERE l.company_id = e.company_id
          AND l.entry_id = e.id
        ) AS total_debit_minor,

        (
          SELECT COALESCE(SUM(l.credit_minor), 0)
          FROM business_journal_lines l
          WHERE l.company_id = e.company_id
          AND l.entry_id = e.id
        ) AS total_credit_minor

      FROM business_journal_entries e

      JOIN business_journals j
        ON j.company_id = e.company_id
        AND j.id = e.journal_id

      WHERE ${conditions.join(' AND ')}

      ORDER BY e.entry_date DESC, e.id DESC
    `,
      )
      .all(...parameters);
  }

  function verifyJournal(companyId, data) {
    const journal = db
      .prepare(
        `
      SELECT *
      FROM business_journals
      WHERE company_id = ?
      AND id = ?
      AND status = 'active'
    `,
      )
      .get(companyId, data.journal_id);

    if (!journal) {
      throw new Error('Active journal not found.');
    }

    if (journal.currency && journal.currency !== data.currency) {
      throw new Error('Journal currency does not match.');
    }

    if (['invoice', 'credit_note'].includes(data.source_type) && journal.journal_type !== 'sale') {
      throw new Error('Select a sales journal.');
    }

    if (data.source_type === 'payment' && !['bank', 'cash'].includes(journal.journal_type)) {
      throw new Error('Select a bank or cash journal.');
    }

    return journal;
  }

  function verifyAccounts(companyId, lines) {
    for (const line of lines) {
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
        .get(companyId, line.account_id);

      if (!account) {
        throw new Error('Active account not found.');
      }

      if (account.account_type === 'receivable') {
        if (!line.customer_id) {
          throw new Error('Customer is required for receivable accounts.');
        }

        if (!line.maturity_date) {
          throw new Error('Maturity date is required for receivable accounts.');
        }
      }

      if (line.customer_id) {
        const customer = db
          .prepare(
            `
          SELECT id
          FROM business_customers
          WHERE company_id = ?
          AND id = ?
        `,
          )
          .get(companyId, line.customer_id);

        if (!customer) {
          throw new Error('Customer not found.');
        }
      }
    }
  }

  function verifyAccountingPeriod(companyId, entryDate) {
    const settings = db
      .prepare(
        `
      SELECT *
      FROM business_accounting_settings
      WHERE company_id = ?
    `,
      )
      .get(companyId);

    if (!settings) {
      throw new Error('Initialize accounting first.');
    }

    if (settings.lock_date && entryDate <= settings.lock_date) {
      throw new Error('The accounting period is locked.');
    }
  }

  // Internal method.
  // The caller must already have an active database transaction.

  function postWithinTransaction(companyId, input) {
    if (!db.isTransaction) {
      throw new Error('An active database transaction is required.');
    }

    const data = validateEntry(input);
    const calculated = validateEntryLines(input.lines);

    verifyAccountingPeriod(companyId, data.entry_date);
    verifyJournal(companyId, data);
    verifyAccounts(companyId, calculated.lines);

    if (data.source_id !== null && findBySource(companyId, data.source_type, data.source_id)) {
      throw new Error('A journal entry already exists for this transaction.');
    }

    const entryNumber = sequences.next(
      companyId,
      data.journal_id,
      'journal_entry',
      data.entry_date,
    );

    const result = db
      .prepare(
        `
      INSERT INTO business_journal_entries (
        company_id,
        journal_id,
        entry_number,
        entry_date,
        source_type,
        source_id,
        reference,
        description,
        currency,
        status
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft')
    `,
      )
      .run(
        companyId,
        data.journal_id,
        entryNumber,
        data.entry_date,
        data.source_type,
        data.source_id,
        data.reference,
        data.description,
        data.currency,
      );

    const entryId = Number(result.lastInsertRowid);

    const insertLine = db.prepare(`
      INSERT INTO business_journal_lines (
        company_id,
        entry_id,
        account_id,
        customer_id,
        description,
        debit_minor,
        credit_minor,
        currency,
        amount_currency_minor,
        maturity_date
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (const line of calculated.lines) {
      insertLine.run(
        companyId,
        entryId,
        line.account_id,
        line.customer_id,
        line.description,
        line.debit_minor,
        line.credit_minor,
        line.currency,
        line.amount_currency_minor,
        line.maturity_date,
      );
    }

    db.prepare(
      `
      UPDATE business_journal_entries
      SET
        status = 'posted',
        posted_at = CURRENT_TIMESTAMP
      WHERE company_id = ?
      AND id = ?
    `,
    ).run(companyId, entryId);

    return get(companyId, entryId);
  }

  // Standalone manual journal posting.

  function post(companyId, input) {
    if (input.source_type && input.source_type !== 'manual') {
      throw new Error('Non-manual entries must be posted through their source service.');
    }

    db.exec('BEGIN IMMEDIATE');

    try {
      const entry = postWithinTransaction(companyId, {
        ...input,
        source_type: 'manual',
        source_id: null,
      });

      db.exec('COMMIT');

      return entry;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  return {
    get,
    list,
    findBySource,
    post,
    postWithinTransaction,
  };
}

module.exports = {
  createJournalEntryRepository,
};
