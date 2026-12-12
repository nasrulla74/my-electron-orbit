const { DatabaseSync } = require('node:sqlite');
const { randomUUID, createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { address, connect } = require('./odoo.cjs');
const { imageInfo, runOcr, suggest } = require('./ocr.cjs');
const { createSimpleReview } = require('./simple-review.cjs');
const { createInvoiceAttachments } = require('./invoice-attachments.cjs');
const { createTextSource } = require('./text-source.cjs');
const { listImportHistory } = require('./import-history.cjs');
const { createImportDeletion } = require('./import-deletion.cjs');
const { createInvoiceWorkflows } = require('../workflows/accounting-workflows.cjs');
const { createWorkflowResolver } = require('../workflows/workflow-runner.cjs');
const { createWorkflowExtraction } = require('../workflows/workflow-extraction.cjs');
const { createWorkflowReview } = require('../workflows/workflow-review.cjs');
const { resolveAccountingAdapter } = require('../accounting/accounting-adapter.cjs');

function registerInvoices(
  { app, ipcMain, auth, safeStorage, isTrustedRequest, ai },
  dependencies = {},
) {
  const fetcher = dependencies.fetcher || fetch;
  const ocr = dependencies.ocr || runOcr;
  const folder = path.join(app.getPath('userData'), 'invoice-images');
  fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(path.join(app.getPath('userData'), 'orbit.sqlite'));
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS invoice_connections(id TEXT PRIMARY KEY,user_id INTEGER NOT NULL REFERENCES users(id),
      name TEXT NOT NULL,origin TEXT NOT NULL,database_name TEXT NOT NULL,login TEXT NOT NULL,encrypted TEXT NOT NULL,revision TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS invoice_imports(id TEXT PRIMARY KEY,user_id INTEGER NOT NULL REFERENCES users(id),
      filename TEXT NOT NULL,image_hash TEXT NOT NULL,extension TEXT NOT NULL,state TEXT NOT NULL,
      step TEXT NOT NULL,error TEXT NOT NULL DEFAULT '',data TEXT NOT NULL DEFAULT '{}',import_key TEXT UNIQUE,created_at TEXT NOT NULL);
    UPDATE invoice_imports SET state='uncertain',error='Orbit stopped during a write. Inspect Odoo before importing again.' WHERE state='working';`);
  const active = new Set();
  const writing = new Set();
  let closed = false;
  const text = (value, size = 200) =>
    String(value || '')
      .trim()
      .slice(0, size);
  const id = (value) => {
    const n = Number(value);
    if (!Number.isSafeInteger(n) || n <= 0) throw new Error('Choose a valid record.');
    return n;
  };
  function current(user) {
    if (closed || auth.current()?.id !== user) throw new Error('Sign in again to continue.');
  }
  function owned(user, connection) {
    current(user);
    const row = db
      .prepare('SELECT * FROM invoice_connections WHERE id=? AND user_id=?')
      .get(connection, user);
    if (!row) throw new Error('Invoice connection not found.');
    return { ...row, database: row.database_name };
  }
  function storage() {
    if (
      !safeStorage.isEncryptionAvailable() ||
      safeStorage.getSelectedStorageBackend?.() === 'basic_text'
    )
      throw new Error('Secure credential storage is unavailable.');
  }
  function unlock(row) {
    storage();
    try {
      return safeStorage.decryptString(Buffer.from(row.encrypted, 'base64'));
    } catch {
      throw new Error('Re-enter the connection password/API key.');
    }
  }
  function job(user, jobId) {
    current(user);
    const row = db
      .prepare('SELECT * FROM invoice_imports WHERE id=? AND user_id=?')
      .get(jobId, user);
    if (!row) throw new Error('Import not found.');
    return { ...row, data: JSON.parse(row.data) };
  }
  function update(row, state, step, error = '') {
    db.prepare('UPDATE invoice_imports SET state=?,step=?,error=?,data=? WHERE id=?').run(
      state,
      step,
      error,
      JSON.stringify(row.data),
      row.id,
    );
    row.state = state;
    row.step = step;
    row.error = error;
  }
  async function api(user, connection, signal) {
    const profile = owned(user, connection);
    const client = await connect(profile, unlock(profile), signal, fetcher);
    return {
      profile,
      client,
      check() {
        current(user);
        if (owned(user, connection).revision !== profile.revision)
          throw new Error('Connection changed. Review the import again.');
      },
    };
  }

  const workflows = createInvoiceWorkflows({
    db,
    current,
    getOptions: (user, input, signal) => actions.options(user, input, signal),
  });

  const companyDomain = (fields, company) =>
    fields.company_ids ? [['company_ids', 'in', [company]]] : [['company_id', '=', company]];
  const list = (call, model, domain, fields, limit = 1000) =>
    call(model, 'search_read', [domain], { fields, order: 'id', limit });
  async function catalogue(client, company, kind, selected = null) {
    const scope = (key, domain) =>
      selected
        ? [...domain, ['id', 'in', [...new Set((selected[key] || []).map(Number))]]]
        : domain;
    const call = client.company(company);
    const companies = await list(
      client.call,
      'res.company',
      [['id', 'in', client.allowed]],
      ['name', 'currency_id'],
    );
    const accountFields = await call('account.account', 'fields_get', [], { attributes: ['type'] });
    const statusField = accountFields.active
      ? 'active'
      : accountFields.deprecated
        ? 'deprecated'
        : '';
    if (!statusField)
      throw new Error(
        'Odoo did not expose an account Active/Deprecated field. Check accounting access rights.',
      );
    const accounts = await list(
      call,
      'account.account',
      scope('accounts', [
        ...companyDomain(accountFields, company),
        [statusField, '=', statusField === 'active'],
        [
          'account_type',
          'in',
          kind === 'out_invoice'
            ? ['income', 'income_other']
            : ['expense', 'expense_direct_cost', 'expense_depreciation'],
        ],
      ]),
      ['name', 'code', 'account_type'],
    );
    const journals = await list(
      call,
      'account.journal',
      scope('journals', [
        ['company_id', '=', company],
        ['type', 'in', ['sale', 'purchase', 'bank', 'cash']],
      ]),
      [
        'name',
        'type',
        'currency_id',
        'inbound_payment_method_line_ids',
        'outbound_payment_method_line_ids',
      ],
    );
    const taxes = await list(
      call,
      'account.tax',
      scope('taxes', [
        ['company_id', '=', company],
        ['type_tax_use', '=', kind === 'out_invoice' ? 'sale' : 'purchase'],
      ]),
      ['name', 'amount', 'price_include'],
    );
    const currencies = await list(
      call,
      'res.currency',
      scope('currencies', [['active', '=', true]]),
      ['name', 'rounding'],
    );
    const methodIds = [
      ...new Set(
        journals.flatMap((row) =>
          kind === 'out_invoice'
            ? row.inbound_payment_method_line_ids
            : row.outbound_payment_method_line_ids,
        ),
      ),
    ];
    const methods = methodIds.length
      ? await call('account.payment.method.line', 'read', [methodIds], { fields: ['name'] })
      : [];
    if ([accounts, journals, taxes, currencies].some((rows) => rows.length === 1000))
      throw new Error(
        'Too many accounting options. Configure a narrower company/account setup in Odoo.',
      );
    return { companies, accounts, journals, taxes, currencies, methods };
  }
  function numeric(value, positive = false) {
    if (value === '' || value === null || typeof value === 'boolean')
      throw new Error('Enter valid amounts and quantities.');
    const result = Number(value);
    if (!Number.isFinite(result) || result < 0 || result > 1000000000 || (positive && !result))
      throw new Error(
        'Amounts must be non-negative and quantities/payment totals must be positive.',
      );
    return result;
  }
  function date(value) {
    if (
      typeof value !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
      !Number.isFinite(Date.parse(value)) ||
      new Date(value).toISOString().slice(0, 10) !== value
    )
      throw new Error('Enter a complete date including the year.');
    return value;
  }
  const invoiceFields = [
    'name',
    'state',
    'move_type',
    'amount_total',
    'amount_tax',
    'amount_residual',
    'payment_state',
    'currency_id',
    'company_id',
    'partner_id',
    'journal_id',
  ];
  async function invoice(call, moveId) {
    const rows = await call('account.move', 'read', [[moveId]], { fields: invoiceFields });
    if (rows.length !== 1) throw new Error('Invoice not accessible.');
    return rows[0];
  }
  async function mutate(user, connection, row, call, model, method, args, kwargs = {}) {
    current(user);
    if (owned(user, connection.id).revision !== connection.revision)
      throw new Error('Connection changed.');
    update(row, 'working', model + '.' + method);
    try {
      return await call(model, method, args, kwargs);
    } catch (error) {
      update(row, error.definite ? 'failed' : 'uncertain', row.step, error.message);
      throw error;
    }
  }
  async function exclusive(user, jobId, action) {
    if (writing.has(user)) throw new Error('An invoice operation is already running.');
    const row = job(user, jobId);
    writing.add(user);
    try {
      return await action(row);
    } catch (error) {
      if (row.state === 'working') update(row, 'uncertain', row.step, error.message);
      throw error;
    } finally {
      writing.delete(user);
    }
  }
  const attachments = createInvoiceAttachments({
    folder,
    api,
    exclusive,
    invoice,
    mutate,
    update,
    id,
  });

  const resolveWorkflow = createWorkflowResolver({
    current,
    getWorkflow: workflows.getWorkflow,
  });

  const extractWorkflow = createWorkflowExtraction({
    ai,
    current,
    exclusive,
    update,
    job,
    fetcher,
  });

  const saveWorkflowReview = createWorkflowReview({
    current,
    exclusive,
    update,
    job,
  });

  const actions = {
    ...workflows,
    extractWorkflow,
    saveWorkflowReview,
    recoverAttachment: attachments.recover,
    textSource: createTextSource({
      db,
      current,
      job,
      resolveWorkflow,
    }),

    recoverAttachment: attachments.recover,

    remove: createImportDeletion({ db, folder, current, isWriting: (user) => writing.has(user) }),
    ...createSimpleReview({
      api,
      job,
      update,
      folder,
      numeric,
      date,
      isWriting: (user) => writing.has(user),
      invoke: (method, user, input, signal) => actions[method](user, input, signal),
    }),
    connections(user) {
      current(user);
      return db
        .prepare(
          'SELECT id,name,origin,database_name AS database,login,revision FROM invoice_connections WHERE user_id=? ORDER BY name',
        )
        .all(user);
    },
    async saveConnection(user, input, signal) {
      current(user);
      storage();
      const previous = input.id ? owned(user, input.id) : null;
      const changed = 'This connection was updated. Reopen its settings and try again.';
      if (previous && input.revision !== undefined && input.revision !== previous.revision)
        throw new Error(changed);
      const profile = {
        origin: address(input.origin),
        database: text(input.database, 100),
        login: text(input.login),
        name: text(input.name, 100),
      };
      if (!profile.database || !profile.login || !profile.name)
        throw new Error('Enter connection name, database and login.');
      if (
        previous &&
        !input.secret &&
        (previous.origin !== profile.origin ||
          previous.database !== profile.database ||
          previous.login !== profile.login)
      )
        throw new Error('Re-enter the password/API key for a changed connection.');
      if (typeof input.secret !== 'string' || input.secret.length > 2000)
        throw new Error('Enter a valid password/API key.');
      const secret = input.secret || (previous ? unlock(previous) : '');
      if (!secret) throw new Error('Enter an Odoo password/API key.');
      await connect(profile, secret, signal, fetcher);
      current(user);
      const values = [
        profile.name,
        profile.origin,
        profile.database,
        profile.login,
        safeStorage.encryptString(secret).toString('base64'),
        randomUUID(),
      ];

      if (previous) {
        const result = db.prepare(
          `UPDATE invoice_connections
           SET name=?,origin=?,database_name=?,login=?,encrypted=?,revision=?
           WHERE id=? AND user_id=? AND revision=?`,
        ).run(...values, previous.id, user, previous.revision);
        if (!result.changes) throw new Error(changed);
      } else {
        db.prepare('INSERT INTO invoice_connections VALUES(?,?,?,?,?,?,?,?)')
          .run(randomUUID(), user, ...values);
      }
      return actions.connections(user);
    },
    async options(user, input, signal) {
      const { client, check } = await api(user, input.connection, signal);
      const companies = await list(
        client.call,
        'res.company',
        [['id', 'in', client.allowed]],
        ['name', 'currency_id'],
      );
      if (!input.company) {
        check();
        return { companies };
      }
      if (!['out_invoice', 'in_invoice'].includes(input.kind))
        throw new Error('Choose customer invoice or vendor bill.');
      const result = await catalogue(client, id(input.company), input.kind);
      check();
      return result;
    },
    async lookup(user, input, signal) {
      const { client, check } = await api(user, input.connection, signal);
      const model = input.type === 'product' ? 'product.product' : 'res.partner';
      const call = client.company(id(input.company));
      const result = await list(
        call,
        model,
        [
          ['name', 'ilike', text(input.query)],
          '|',
          ['company_id', '=', false],
          ['company_id', '=', Number(input.company)],
        ],
        model === 'res.partner' ? ['name', 'email', 'vat'] : ['name', 'default_code'],
        50,
      );
      check();
      return result;
    },
    async scan(user, input, signal) {
      current(user);

      const workflow = resolveWorkflow(user, input);

      const image = imageInfo(input.bytes);
      const jobId = randomUUID();

      const filename = text(input.filename || 'invoice.' + image.extension, 120).replace(
        /[^a-zA-Z0-9._ -]/g,
        '_',
      );

      const location = path.join(folder, jobId + '.' + image.extension);

      fs.writeFileSync(location, image.data, {
        mode: 0o600,
      });

      try {
        const raw = await ocr(location, signal);

        current(user);

        const data = {
          source_type: 'image',
          source_kind:
            workflow?.kind || (input.kind === 'in_invoice' ? 'in_invoice' : 'out_invoice'),
          raw,
          suggestion: suggest(raw),
        };

        db.prepare(
          `
            INSERT INTO invoice_imports (
                id,
                user_id,
                filename,
                image_hash,
                extension,
                state,
                step,
                data,
                created_at,
                workflow_id,
                workflow_snapshot
            )
            VALUES (
                ?, ?, ?, ?, ?,
                'scanned',
                'OCR complete',
                ?, ?, ?, ?
            )
        `,
        ).run(
          jobId,
          user,
          filename,
          createHash('sha256').update(image.data).digest('hex'),
          image.extension,
          JSON.stringify(data),
          new Date().toISOString(),
          workflow?.id ?? null,
          workflow?.snapshot ?? null,
        );

        return job(user, jobId);
      } catch (error) {
        fs.rmSync(location, { force: true });
        throw error;
      }
    },
    history(user) {
      current(user);
      return listImportHistory(db, user);
    },
    get(user, input) {
      return job(user, input.id);
    },
    async refresh(user, input, signal) {
      if (writing.has(user)) throw new Error('Wait for the invoice operation to finish.');
      const row = job(user, input.id);
      const saved = row.data.input;
      if (!row.data.invoice_id || !saved)
        throw new Error('No confirmed Odoo invoice ID is available. Inspect Odoo manually.');
      const { client, profile, check } = await api(user, saved.connection, signal);
      if (profile.revision !== saved.revision)
        throw new Error('Connection changed. Inspect the invoice directly in Odoo.');
      row.data.invoice = await invoice(client.company(saved.company), row.data.invoice_id);
      check();
      row.data.total_matches =
        Math.abs(row.data.invoice.amount_total - saved.total) < saved.rounding / 2 + 0.000001;
      const latest = job(user, row.id);
      if (writing.has(user) || latest.state !== row.state)
        throw new Error('Import changed. Refresh again after the operation completes.');
      row.data.simple_plan = latest.data.simple_plan;
      row.data.review_text = latest.data.review_text;
      update(row, row.state, row.step, row.error);
      return job(user, row.id);
    },
    async createDraft(user, input, signal) {
      return exclusive(user, input.id, async (row) => {
        if (row.state !== 'scanned')
          throw new Error(
            'This import has already been processed. Review its history and Odoo record.',
          );
        if (input.reviewed !== true || !['out_invoice', 'in_invoice'].includes(input.kind))
          throw new Error('Review and confirm the extracted information.');
        const company = id(input.company);
        const sourceTotal = numeric(input.total, true);
        const invoiceDate = date(input.date);
        const due = input.due ? date(input.due) : invoiceDate;
        const { client, profile, check } = await api(user, input.connection, signal);
        if (input.expected_revision && input.expected_revision !== profile.revision)
          throw new Error('Connection changed. Review the matches again.');
        const call = client.company(company);
        const options = await catalogue(client, company, input.kind, {
          accounts: input.lines?.map((line) => line.account),
          journals: [input.journal],
          taxes: input.lines?.flatMap((line) => line.taxes || []),
          currencies: [input.currency],
        });
        const currency = options.currencies.find((item) => item.id === Number(input.currency));
        const journal = options.journals.find(
          (item) =>
            item.id === Number(input.journal) &&
            item.type === (input.kind === 'out_invoice' ? 'sale' : 'purchase'),
        );
        if (!currency || !journal)
          throw new Error('Choose an invoice currency and the correct sales/purchase journal.');
        if (journal.currency_id && journal.currency_id[0] !== currency.id)
          throw new Error('The invoice journal uses another currency.');
        if (!Array.isArray(input.lines) || !input.lines.length || input.lines.length > 100)
          throw new Error('Enter 1–100 invoice lines.');
        const lines = input.lines.map((line) => {
          const account = options.accounts.find((item) => item.id === Number(line.account));
          const taxes = [...new Set((line.taxes || []).map(Number))];
          if (!account || taxes.some((tax) => !options.taxes.some((item) => item.id === tax)))
            throw new Error('Choose valid accounts and taxes for this company and invoice type.');
          if (!text(line.name) || (!line.product && line.new_product !== true))
            throw new Error(
              'Each line needs a description and an existing product or Create product selected.',
            );
          return {
            name: text(line.name),
            product_name: text(line.product_name || line.name),
            quantity: numeric(line.quantity, true),
            price: numeric(line.price),
            account: account.id,
            taxes,
            product: line.product ? id(line.product) : 0,
            new_product: line.new_product === true,
          };
        });
        const partnerName = text(input.partner_name);
        const email = text(input.email);
        const vat = text(input.vat);
        let partner = input.partner ? id(input.partner) : 0;
        if (!partner && (!partnerName || input.new_partner !== true))
          throw new Error('Select a contact or confirm creating a new customer/vendor.');
        const available = [['company_id', 'in', [false, company]]];
        if (partner) {
          if (
            !(await list(call, 'res.partner', [['id', '=', partner], ...available], ['name']))
              .length
          )
            throw new Error('Selected contact is unavailable for this company.');
        } else {
          const matches = await list(
            call,
            'res.partner',
            [
              [vat ? 'vat' : email ? 'email' : 'name', '=ilike', vat || email || partnerName],
              ...available,
            ],
            ['name'],
          );
          if (matches.length)
            throw new Error(
              'A matching contact already exists. Search and select it instead of creating another.',
            );
        }
        for (const line of lines) {
          const matches = await list(
            call,
            'product.product',
            [
              line.product ? ['id', '=', line.product] : ['name', '=ilike', line.product_name],
              ...available,
            ],
            ['name'],
          );
          if (line.product && !matches.length)
            throw new Error('A selected product is unavailable.');
          if (!line.product && matches.length)
            throw new Error('Product ' + line.name + ' already exists. Search and select it.');
        }
        const reference = text(input.reference);
        if (
          reference &&
          (
            await list(
              call,
              'account.move',
              [
                ['company_id', '=', company],
                ['move_type', '=', input.kind],
                ['ref', '=', reference],
                ['state', '!=', 'cancel'],
              ],
              ['name'],
              1,
            )
          ).length
        ) {
          throw new Error(
            'An invoice/bill with this source reference already exists. Review it in Odoo.',
          );
        }
        const key = createHash('sha256')
          .update(
            JSON.stringify([
              user,
              profile.origin,
              profile.database,
              company,
              input.kind,
              row.image_hash,
            ]),
          )
          .digest('hex');
        const deleted = db
          .prepare(
            'SELECT invoice_id FROM invoice_import_deletions WHERE import_key=? AND user_id=?',
          )
          .get(key, user);
        if (deleted)
          throw new Error(
            'This source was already submitted' +
              (deleted.invoice_id ? ' to Odoo invoice #' + deleted.invoice_id : '') +
              '. Its local import was deleted. Check Odoo before importing it again.',
          );
        const duplicate = db
          .prepare('SELECT id FROM invoice_imports WHERE import_key=? AND id!=?')
          .get(key, row.id);
        if (duplicate)
          throw new Error(
            'This source has already been submitted to this company. Review import ' +
              duplicate.id +
              '.',
          );
        if (row.extension === 'txt' && input.attach_image === true)
          throw new Error('Text-only imports have no image to attach.');
        const imageAttachment =
          input.attach_image === false || row.extension === 'txt'
            ? null
            : await attachments.prepare(call, row);
        check();
        row.data.input = {
          connection: profile.id,
          revision: profile.revision,
          company,
          kind: input.kind,
          currency: currency.id,
          journal: journal.id,
          total: sourceTotal,
          rounding: currency.rounding,
          date: invoiceDate,
          reference,
          attach_image: Boolean(imageAttachment),
        };
        row.data.products = [];
        db.prepare('UPDATE invoice_imports SET import_key=? WHERE id=?').run(key, row.id);
        if (!partner)
          partner = id(
            await mutate(user, profile, row, call, 'res.partner', 'create', [
              {
                name: partnerName,
                email,
                vat,
                [input.kind === 'out_invoice' ? 'customer_rank' : 'supplier_rank']: 1,
              },
            ]),
          );
        row.data.partner = partner;
        update(row, 'working', 'Contact ready');
        const created = new Map();
        for (const line of lines) {
          if (!line.product) {
            const cache = line.product_name.toLowerCase();
            line.product =
              created.get(cache) ||
              id(
                await mutate(user, profile, row, call, 'product.product', 'create', [
                  {
                    name: line.product_name,
                    type: 'service',
                    taxes_id: [[6, 0, []]],
                    supplier_taxes_id: [[6, 0, []]],
                    [input.kind === 'out_invoice'
                      ? 'property_account_income_id'
                      : 'property_account_expense_id']: line.account,
                  },
                ]),
              );
            created.set(cache, line.product);
            row.data.products.push(line.product);
            update(row, 'working', 'Product ready');
          }
        }
        const moveId = id(
          await mutate(user, profile, row, call, 'account.move', 'create', [
            {
              move_type: input.kind,
              company_id: company,
              partner_id: partner,
              journal_id: journal.id,
              currency_id: currency.id,
              invoice_date: invoiceDate,
              invoice_date_due: due,
              ref: reference,
              invoice_line_ids: lines.map((line) => [
                0,
                0,
                {
                  product_id: line.product,
                  name: line.name,
                  quantity: line.quantity,
                  price_unit: line.price,
                  account_id: line.account,
                  tax_ids: [[6, 0, line.taxes]],
                },
              ]),
            },
          ]),
        );
        row.data.invoice_id = moveId;
        update(row, 'working', 'Draft created');
        if (imageAttachment) {
          row.data.attachment_id = id(
            await mutate(
              user,
              profile,
              row,
              call,
              'ir.attachment',
              'create',
              [{ ...imageAttachment.values, res_id: moveId }],
              imageAttachment.options,
            ),
          );
          update(row, 'working', 'ir.attachment.create');
        }
        row.data.invoice = await invoice(call, moveId);
        row.data.total_matches =
          Math.abs(row.data.invoice.amount_total - sourceTotal) < currency.rounding / 2 + 0.000001;
        update(
          row,
          'draft',
          row.data.total_matches
            ? 'Draft ready for review'
            : 'Total mismatch: correct the draft in Odoo before posting',
        );
        return job(user, row.id);
      });
    },
    async post(user, input, signal) {
      return exclusive(user, input.id, async (row) => {
        if (row.state !== 'draft' || input.confirmed !== true)
          throw new Error('Review the draft and confirm posting.');
        const saved = row.data.input;
        const { client, profile, check } = await api(user, saved.connection, signal);
        if (profile.revision !== saved.revision)
          throw new Error(
            'Connection changed after draft creation. Complete this invoice directly in Odoo.',
          );
        const call = client.company(saved.company);
        const move = await invoice(call, row.data.invoice_id);
        if (
          !['draft', 'posted'].includes(move.state) ||
          move.company_id[0] !== saved.company ||
          move.move_type !== saved.kind ||
          move.currency_id[0] !== saved.currency ||
          move.partner_id[0] !== row.data.partner ||
          move.journal_id[0] !== saved.journal ||
          Math.abs(move.amount_total - saved.total) >= saved.rounding / 2 + 0.000001
        )
          throw new Error(
            'The draft identity or total differs from the reviewed import. Review/correct it in Odoo.',
          );
        let payment;
        if (input.record_payment === true) {
          const options = await catalogue(client, saved.company, saved.kind, {
            journals: [input.payment_journal],
            currencies: [saved.currency],
          });
          const journal = options.journals.find(
            (item) =>
              item.id === Number(input.payment_journal) && ['bank', 'cash'].includes(item.type),
          );
          const methods =
            journal &&
            (saved.kind === 'out_invoice'
              ? journal.inbound_payment_method_line_ids
              : journal.outbound_payment_method_line_ids);
          if (!journal || !methods.includes(Number(input.method)))
            throw new Error('Choose a valid cash/bank journal and payment method.');
          if (journal.currency_id && journal.currency_id[0] !== saved.currency)
            throw new Error('Choose a payment journal compatible with the invoice currency.');
          const amount = numeric(input.amount, true);
          if (amount > move.amount_residual + saved.rounding / 2)
            throw new Error('Payment exceeds the invoice amount due.');
          payment = {
            journal_id: journal.id,
            payment_method_line_id: id(input.method),
            amount,
            payment_date: date(input.payment_date),
            currency_id: saved.currency,
          };
        }
        check();
        if (move.state === 'draft')
          await mutate(user, profile, row, call, 'account.move', 'action_post', [[move.id]]);
        if (payment) {
          const context = {
            active_model: 'account.move',
            active_ids: [move.id],
            active_id: move.id,
          };
          const wizard = id(
            await mutate(
              user,
              profile,
              row,
              call,
              'account.payment.register',
              'create',
              [payment],
              { context },
            ),
          );
          row.data.payment_wizard = wizard;
          update(row, 'working', 'Registering payment');
          await mutate(
            user,
            profile,
            row,
            call,
            'account.payment.register',
            'action_create_payments',
            [[wizard]],
            { context },
          );
          row.data.payment = payment;
        }
        row.data.invoice = await invoice(call, move.id);
        update(row, 'posted', 'Invoice posted; check payment state and amount due below');
        return job(user, row.id);
      });
    },
  };
  for (const [name, action] of Object.entries(actions))
    ipcMain.handle('invoices:' + name, async (event, input = {}) => {
      if (!isTrustedRequest(event)) return { error: 'Untrusted request.' };
      const controller = new AbortController();
      active.add(controller);
      const timer = setTimeout(() => controller.abort(), 180000);
      try {
        const user = auth.current();
        if (!user) throw new Error('Sign in to import invoices.');
        const data = await action(user.id, input, controller.signal);
        current(user.id);
        return { data };
      } catch (error) {
        return { error: error.message || 'Invoice operation failed. Review import history.' };
      } finally {
        clearTimeout(timer);
        active.delete(controller);
      }
    });
  return {
    async readAccountingTransaction(userId, connectionId, companyId, expectedRevision, input) {
      current(userId);

      const signal = AbortSignal.timeout(120000);

      const { client, profile, check } = await api(userId, connectionId, signal);

      if (profile.revision !== expectedRevision) {
        throw new Error('Connection changed. Reauthorize this company.');
      }

      if (!client.allowed.includes(companyId)) {
        throw new Error('Odoo company is not authorized.');
      }

      const adapter = resolveAccountingAdapter(client.version);

      const transaction = await adapter.getTransaction(client, companyId, input);

      check();

      return {
        ...transaction,
        connection_revision: profile.revision,
        retrieved_at: new Date().toISOString(),
      };
    },

    async readAccountingTransactions(userId, connectionId, companyId, expectedRevision, input) {
      current(userId);

      const signal = AbortSignal.timeout(120000);

      const { client, profile, check } = await api(userId, connectionId, signal);

      if (profile.revision !== expectedRevision) {
        throw new Error('Connection changed. Reauthorize this company.');
      }

      if (!client.allowed.includes(companyId)) {
        throw new Error('Odoo company is not authorized.');
      }

      const adapter = resolveAccountingAdapter(client.version);

      const result = await adapter.listTransactions(client, companyId, input);

      check();

      if (result.records.some((row) => row.company_id !== companyId)) {
        throw new Error('Unexpected company records returned.');
      }

      return {
        ...result,
        company_id: companyId,
        connection_revision: profile.revision,
        retrieved_at: new Date().toISOString(),
      };
    },

    async readAccountingCatalogue(userId, connectionId, companyId, expectedRevision) {
      current(userId);

      const signal = AbortSignal.timeout(120000);

      const { client, profile, check } = await api(userId, connectionId, signal);

      if (profile.revision !== expectedRevision) {
        throw new Error('Connection changed. Reauthorize this company.');
      }

      if (!client.allowed.includes(companyId)) {
        throw new Error('Odoo company is not authorized.');
      }

      const adapter = resolveAccountingAdapter(client.version);

      const accounts = await adapter.listAccounts(client, companyId);

      check();

      const journals = await adapter.listJournals(client, companyId);

      check();

      return {
        company_id: companyId,
        connection_revision: profile.revision,
        accounts,
        journals,
        retrieved_at: new Date().toISOString(),
      };
    },

    async validateAgentCompany(userId, connectionId, companyId) {
      current(userId);

      const signal = AbortSignal.timeout(60000);

      const { client, profile, check } = await api(userId, connectionId, signal);

      if (!client.allowed.includes(companyId)) {
        throw new Error('Odoo company is not authorized.');
      }

      const rows = await client.company(companyId)('res.company', 'read', [[companyId]], {
        fields: ['name', 'currency_id'],
      });

      check();

      const company = rows.find((row) => row.id === companyId);

      if (!company) {
        throw new Error('Company not found.');
      }

      return {
        id: company.id,
        name: company.name,
        currency_id: company.currency_id,
        connection_revision: profile.revision,
        version: client.version,
      };
    },
    cancelAll() {
      for (const controller of active) controller.abort();
    },
    close() {
      this.cancelAll();
      closed = true;
      db.close();
    },
  };
}

module.exports = { registerInvoices };
