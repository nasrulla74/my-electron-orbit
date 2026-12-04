const { validatePeriod, validatePagination } = require('../accounting-validation.cjs');

const SUPPORTED_VERSIONS = Object.freeze([18, 19, 20]);
async function listAccounts(client, companyId) {
  const call = client.company(companyId);

  const fields = await call('account.account', 'fields_get', [], {
    attributes: ['type'],
  });

  const companyField = fields.company_ids ? 'company_ids' : fields.company_id ? 'company_id' : null;

  if (!companyField) {
    throw new Error('Unable to determine the account company scope.');
  }

  const domain =
    companyField === 'company_ids'
      ? [[companyField, 'in', [companyId]]]
      : [[companyField, '=', companyId]];

  const readFields = ['name', 'code', 'account_type'];

  for (const field of ['reconcile', 'active', 'deprecated', 'currency_id']) {
    if (fields[field]) {
      readFields.push(field);
    }
  }

  const rows = await call('account.account', 'search_read', [domain], {
    fields: readFields,
    order: 'id asc',
    limit: 5001,
    context: {
      active_test: false,
    },
  });

  if (rows.length > 5000) {
    throw new Error('More than 5,000 accounts found. Pagination is required.');
  }

  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    code: row.code || '',
    account_type: row.account_type,
    reconcile: Boolean(row.reconcile),
    active: Object.hasOwn(row, 'active')
      ? Boolean(row.active)
      : Object.hasOwn(row, 'deprecated')
        ? !row.deprecated
        : null,
    currency: row.currency_id?.[1] || '',
  }));
}

async function listJournals(client, companyId) {
  const call = client.company(companyId);

  const rows = await call('account.journal', 'search_read', [[['company_id', '=', companyId]]], {
    fields: ['name', 'code', 'type', 'currency_id', 'active'],
    order: 'code asc, id asc',
    limit: 1001,
    context: {
      active_test: false,
    },
  });

  if (rows.length > 1000) {
    throw new Error('More than 1,000 journals found. Pagination is required.');
  }

  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    code: row.code,
    type: row.type,
    currency: row.currency_id?.[1] || '',
    active: Boolean(row.active),
  }));
}

async function listTransactions(client, companyId, input) {
  const period = validatePeriod(input);
  const pagination = validatePagination(input);

  const call = client.company(companyId);

  const domain = [
    ['company_id', '=', companyId],
    ['date', '>=', period.date_from],
    ['date', '<=', period.date_to],
    ['id', '>', pagination.after_id],
  ];

  const allowedStates = ['all', 'draft', 'posted', 'cancel'];

  const state = input.state || 'all';

  if (!allowedStates.includes(state)) {
    throw new Error('Invalid transaction status.');
  }

  if (state !== 'all') {
    domain.push(['state', '=', state]);
  }

  const allowedTypes = [
    'all',
    'entry',
    'out_invoice',
    'in_invoice',
    'out_refund',
    'in_refund',
    'out_receipt',
    'in_receipt',
  ];

  const moveType = input.move_type || 'all';

  if (!allowedTypes.includes(moveType)) {
    throw new Error('Invalid transaction type.');
  }

  if (moveType !== 'all') {
    domain.push(['move_type', '=', moveType]);
  }

  const rows = await call('account.move', 'search_read', [domain], {
    fields: [
      'name',
      'date',
      'ref',
      'move_type',
      'state',
      'journal_id',
      'partner_id',
      'currency_id',
      'company_id',
      'invoice_date',
      'invoice_date_due',
      'amount_untaxed',
      'amount_tax',
      'amount_total',
      'amount_residual',
      'payment_state',
    ],
    order: 'id asc',
    limit: pagination.limit + 1,
  });

  const hasMore = rows.length > pagination.limit;

  const records = rows.slice(0, pagination.limit).map((row) => ({
    id: row.id,
    name: row.name || '',
    date: row.date,
    reference: row.ref || '',
    move_type: row.move_type,
    state: row.state,
    journal_id: row.journal_id?.[0] || null,
    journal_name: row.journal_id?.[1] || '',
    partner_name: row.partner_id?.[1] || '',
    currency: row.currency_id?.[1] || '',
    company_id: row.company_id?.[0],
    invoice_date: row.invoice_date || null,
    due_date: row.invoice_date_due || null,
    amount_untaxed: row.amount_untaxed,
    amount_tax: row.amount_tax,
    amount_total: row.amount_total,
    amount_residual: row.amount_residual,
    payment_state: row.payment_state || '',
  }));

  return {
    records,
    has_more: hasMore,
    next_cursor: hasMore && records.length ? records[records.length - 1].id : null,
  };
}

async function getTransaction(client, companyId, input) {
  const period = validatePeriod(input);
  const moveId = Number(input.move_id);

  if (!Number.isSafeInteger(moveId) || moveId <= 0) {
    throw new Error('Invalid transaction ID.');
  }

  const call = client.company(companyId);

  const moves = await call(
    'account.move',
    'search_read',
    [
      [
        ['id', '=', moveId],
        ['company_id', '=', companyId],
        ['date', '>=', period.date_from],
        ['date', '<=', period.date_to],
      ],
    ],
    {
      fields: [
        'name',
        'date',
        'ref',
        'state',
        'move_type',
        'journal_id',
        'partner_id',
        'currency_id',
        'company_id',
        'line_ids',
      ],
      limit: 1,
    },
  );

  const move = moves[0];

  if (!move || move.company_id?.[0] !== companyId) {
    throw new Error('Transaction is unavailable in the selected company and period.');
  }

  const rows = await call(
    'account.move.line',
    'search_read',
    [
      [
        ['move_id', '=', moveId],
        ['company_id', '=', companyId],
      ],
    ],
    {
      fields: [
        'move_id',
        'company_id',
        'account_id',
        'name',
        'partner_id',
        'debit',
        'credit',
        'balance',
        'amount_currency',
        'currency_id',
        'display_type',
      ],
      order: 'id asc',
      limit: 1001,
    },
  );

  if (rows.length > 1000) {
    throw new Error('This transaction requires journal line pagination.');
  }

  if (rows.some((row) => row.company_id?.[0] !== companyId || row.move_id?.[0] !== moveId)) {
    throw new Error('Unexpected journal lines returned.');
  }

  const returnedIds = new Set(rows.map((row) => row.id));

  if (
    !Array.isArray(move.line_ids) ||
    move.line_ids.length !== returnedIds.size ||
    move.line_ids.some((id) => !returnedIds.has(id))
  ) {
    throw new Error('Unable to retrieve all journal entry lines.');
  }

  return {
    id: move.id,
    name: move.name || '',
    date: move.date,
    reference: move.ref || '',
    state: move.state,
    move_type: move.move_type,
    company_id: companyId,
    journal_name: move.journal_id?.[1] || '',
    partner_name: move.partner_id?.[1] || '',
    currency: move.currency_id?.[1] || '',

    lines: rows.map((row) => ({
      id: row.id,
      account_id: row.account_id?.[0] || null,
      account_name: row.account_id?.[1] || '',
      label: row.name || '',
      partner_name: row.partner_id?.[1] || '',
      debit: row.debit,
      credit: row.credit,
      balance: row.balance,
      amount_currency: row.amount_currency,
      currency: row.currency_id?.[1] || '',
      display_type: row.display_type || '',
    })),
  };
}

function createModernAdapter(version) {
  if (!SUPPORTED_VERSIONS.includes(version)) {
    throw new Error('Unsupported Odoo accounting version.');
  }

  return Object.freeze({
    id: 'odoo-modern',
    version,
    transport: 'jsonrpc',
    listAccounts,
    listJournals,
    listTransactions,
    getTransaction,

    capabilities: Object.freeze({
      company: true,
      accounts: true,
      journals: true,
      transactions: true,
      invoices: true,
      trial_balance: false,
      profit_and_loss: false,
      balance_sheet: false,
      reconciliation: false,
      financial_writes: false,
    }),
  });
}

module.exports = {
  SUPPORTED_VERSIONS,
  createModernAdapter,
};
