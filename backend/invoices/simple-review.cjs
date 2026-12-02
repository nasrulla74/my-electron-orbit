const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { normalize, missing, parse, money, paymentDefaults } = require('./review-text.cjs');
const { vendorDefaults, fillVendorBlanks } = require('./vendor-defaults.cjs');
const { validateWorkflowDestination } = require('../workflows/workflow-validation.cjs');

function createSimpleReview({ api, job, update, folder, numeric, date, invoke, isWriting }) {
  const fold = (value) =>
    String(value)
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]/gu, '');
  async function search(call, model, domain, fields) {
    return call(model, 'search_read', [domain], {
      fields: [...new Set(['name', ...fields])],
      limit: 21,
      order: 'id',
    });
  }
  async function match(
    call,
    model,
    label,
    value,
    domain,
    fields = [],
    optional = false,
    key = 'name',
  ) {
    const requested = String(value || '').trim();
    const byId = requested.match(/^#(\d+)$/);
    let rows = await search(
      call,
      model,
      [
        ...domain,
        ...(byId ? [['id', '=', Number(byId[1])]] : requested ? [[key, '=ilike', requested]] : []),
      ],
      fields,
    );
    if (requested && !byId)
      rows = rows.filter((row) => String(row[key]).toLowerCase() === requested.toLowerCase());
    if (!rows.length && requested && !byId && key === 'name') {
      const tokens = requested.match(/[\p{L}\p{N}]{2,}/gu) || [];
      if (tokens.length) {
        const candidates = await search(
          call,
          model,
          [...domain, ['name', 'ilike', tokens.join('%')]],
          fields,
        );
        if (candidates.length === 21)
          throw new Error(label + ': too many matches. Enter the exact name or #ID.');
        rows = candidates.filter((row) => fold(row.name) === fold(requested));
      }
    }
    if (rows.length > 1)
      throw new Error(
        label +
          ': multiple matches: ' +
          rows
            .slice(0, 8)
            .map((row) => row.name + ' (#' + row.id + ')')
            .join(', ') +
          '. Use the matching #ID in the review text.',
      );
    if (!rows.length && !optional)
      throw new Error(label + ': no matching record. Check its name/code in the review text.');
    return rows[0] || null;
  }
  async function resolve(user, input, signal) {
    const row = job(user, input.id);

    input = validateWorkflowDestination(row, input);

    const originalReview = row.data.review_text;
    if (isWriting(user)) throw new Error('Wait for the invoice operation to finish.');
    if (!['scanned', 'draft'].includes(row.state))
      throw new Error('This import has already been processed. Review its history.');
    const parsed = parse(input.review_text, row.state === 'scanned');
    const hasImage =
      ['png', 'jpg'].includes(row.extension) &&
      fs.existsSync(path.join(folder, row.id + '.' + row.extension));
    const attachImage =
      row.state === 'scanned' &&
      (input.attach_image === undefined ? hasImage : input.attach_image === true);
    if (attachImage && !hasImage)
      throw new Error('There is no source image to attach. Clear Attach source image.');
    if (!['out_invoice', 'in_invoice'].includes(input.kind))
      throw new Error('Choose customer invoice or vendor bill.');
    const company = Number(input.company);
    const { client, profile, check } = await api(user, input.connection, signal);
    const call = client.company(company);
    const companyRows = await client.call('res.company', 'read', [[company]], {
      fields: ['name', 'currency_id'],
    });
    const companyRow = companyRows[0];
    if (!companyRow) throw new Error('Choose an allowed company.');
    const currency = await match(
      call,
      'res.currency',
      'Currency',
      parsed.currency || '#' + companyRow.currency_id[0],
      [['active', '=', true]],
      ['rounding'],
    );
    const total = numeric(money(parsed.total), true);
    const invoiceDate = date(parsed.date);
    const due = parsed.due ? date(parsed.due) : invoiceDate;
    const post = input.post === true;
    const pay = input.record_payment === true;
    if (pay && !post) throw new Error('Select Post invoice before recording a payment.');
    const summary = {
      attach_image: row.state === 'scanned' ? attachImage : Boolean(row.data.attachment_id),
      company: companyRow.name,
      currency: currency.name,
      total,
      date: invoiceDate,
      due,
      reference: parsed.reference || '',
      lines: [],
    };
    let values;
    if (row.state === 'scanned') {
      const journal = await match(
        call,
        'account.journal',
        'Journal',
        parsed.journal,
        [
          ['company_id', '=', company],
          ['type', '=', input.kind === 'out_invoice' ? 'sale' : 'purchase'],
        ],
        ['currency_id'],
      );
      if (journal.currency_id && journal.currency_id[0] !== currency.id)
        throw new Error('Journal currency differs from the reviewed currency.');
      const available = [['company_id', 'in', [false, company]]];
      const partner = await match(
        call,
        'res.partner',
        'Customer/Vendor',
        parsed.partner_name,
        available,
        [],
        true,
      );
      if (!partner && /^#\d+$/.test(parsed.partner_name))
        throw new Error('The selected customer ID is not available.');
      const fields = await call('account.account', 'fields_get', [], { attributes: ['type'] });
      const active = fields.active ? 'active' : fields.deprecated ? 'deprecated' : '';
      if (!active) throw new Error('Cannot verify active accounting accounts.');
      const accounts = [
        fields.company_ids ? ['company_ids', 'in', [company]] : ['company_id', '=', company],
        [active, '=', active === 'active'],
        [
          'account_type',
          'in',
          input.kind === 'out_invoice'
            ? ['income', 'income_other']
            : ['expense', 'expense_direct_cost', 'expense_depreciation'],
        ],
      ];
      const lines = [];
      if (parsed.lines.length > 100) throw new Error('Use at most 100 product blocks.');
      for (const line of parsed.lines) {
        const product = await match(
          call,
          'product.product',
          'Product',
          line.name,
          available,
          ['property_account_income_id', 'property_account_expense_id'],
          true,
        );
        if (!product && /^#\d+$/.test(line.name))
          throw new Error('The selected product ID is not available.');
        const fallback =
          product?.[
            input.kind === 'out_invoice'
              ? 'property_account_income_id'
              : 'property_account_expense_id'
          ];
        const accountText = line.account || (fallback ? '#' + fallback[0] : '');
        if (!accountText)
          throw new Error('Account: enter an income/expense account code for ' + line.name + '.');
        const code = accountText.match(/^([\w.-]*\d[\w.-]*)(?:\s|$)/)?.[1];
        const account = await match(
          call,
          'account.account',
          'Account',
          code || accountText,
          accounts,
          ['code'],
          false,
          code ? 'code' : 'name',
        );
        const taxRows = [];
        const namedTaxes = /^none$/i.test(line.taxes)
          ? []
          : line.taxes
              .split(';')
              .map((value) => value.trim())
              .filter(Boolean);
        if (!/^none$/i.test(line.taxes) && (!namedTaxes.length || namedTaxes.length > 10))
          throw new Error('Use Taxes: none or up to 10 tax names separated by semicolons.');
        for (const taxName of namedTaxes) {
          const tax = await match(
            call,
            'account.tax',
            'Taxes',
            taxName,
            [
              ['company_id', '=', company],
              ['type_tax_use', '=', input.kind === 'out_invoice' ? 'sale' : 'purchase'],
            ],
            [],
          );
          taxRows.push(tax);
        }
        const quantity = numeric(money(line.quantity), true);
        const price = numeric(money(line.price));
        lines.push({
          name: line.description || product?.name || line.name,
          product_name: product?.name || line.name,
          quantity,
          price,
          account: account.id,
          taxes: [...new Set(taxRows.map((tax) => tax.id))],
          product: product?.id || 0,
          new_product: !product,
        });
        summary.lines.push({
          product: product?.name || line.name,
          new_product: !product,
          description: line.description || '',
          quantity,
          price,
          account: account.code + ' · ' + account.name,
          taxes: taxRows.map((tax) => tax.name).join('; ') || 'none',
        });
      }
      summary.contact = partner?.name || parsed.partner_name;
      summary.new_contact = !partner;
      summary.journal = journal.name;
      values = {
        id: row.id,
        connection: profile.id,
        expected_revision: profile.revision,
        company,
        kind: input.kind,
        reviewed: true,
        partner: partner?.id || 0,
        partner_name: partner?.name || parsed.partner_name,
        new_partner: !partner,
        attach_image: attachImage,
        date: invoiceDate,
        due,
        reference: parsed.reference || '',
        total,
        currency: currency.id,
        journal: journal.id,
        lines,
      };
    } else {
      const saved = row.data.input;
      if (
        !post ||
        saved.connection !== profile.id ||
        saved.company !== company ||
        saved.kind !== input.kind ||
        saved.revision !== profile.revision
      ) {
        throw new Error(
          'Use the original connection/company and select Post invoice to complete this draft.',
        );
      }
      if (saved.currency !== currency.id || saved.total !== total)
        throw new Error('Review currency/total must match the existing draft import.');
      summary.existing_invoice = row.data.invoice_id;
    }
    let payment = { id: row.id, confirmed: true, record_payment: pay };
    if (pay) {
      const journal = await match(
        call,
        'account.journal',
        'Payment journal',
        parsed.payment_journal || 'Bank',
        [
          ['company_id', '=', company],
          ['type', 'in', ['bank', 'cash']],
        ],
        ['currency_id', 'inbound_payment_method_line_ids', 'outbound_payment_method_line_ids'],
      );
      if (journal.currency_id && journal.currency_id[0] !== currency.id)
        throw new Error('Payment journal uses another currency.');
      const ids =
        input.kind === 'out_invoice'
          ? journal.inbound_payment_method_line_ids
          : journal.outbound_payment_method_line_ids;
      const method = await match(
        call,
        'account.payment.method.line',
        'Payment method',
        parsed.method || 'Manual Payment',
        [['id', 'in', ids]],
      );
      const paymentDate =
        !parsed.payment_date || /^invoice[_ ]date$/i.test(parsed.payment_date)
          ? invoiceDate
          : date(parsed.payment_date);
      const amount =
        !parsed.amount || /^invoice[_ ]amount$/i.test(parsed.amount)
          ? total
          : numeric(money(parsed.amount), true);
      payment = {
        ...payment,
        payment_journal: journal.id,
        method: method.id,
        amount,
        payment_date: paymentDate,
      };
      if (payment.amount > total + currency.rounding / 2)
        throw new Error('Payment amount exceeds the reviewed total.');
      summary.payment = {
        journal: journal.name,
        method: method.name,
        amount: payment.amount,
        date: payment.payment_date,
      };
    }
    check();
    const latest = job(user, row.id);
    if (row.workflow_id && latest.data.review_text !== originalReview) {
      throw new Error('The document review changed during validation. Please validate again.');
    }
    if (isWriting(user) || latest.state !== row.state)
      throw new Error('Import changed. Review again after the operation completes.');
    row.data = latest.data;
    const token = randomUUID();
    const plan = {
      token,
      created: Date.now(),
      revision: profile.revision,
      connection: profile.id,
      state: row.state,
      input: values,
      post,
      payment,
      summary,
    };
    row.data.review_text = input.review_text;
    row.data.simple_plan = plan;
    update(row, row.state, row.step, row.error);
    return plan;
  }
  return {
    source(user, input) {
      const row = job(user, input.id);
      let image = '';
      const file = path.join(folder, row.id + '.' + row.extension);
      if (['png', 'jpg'].includes(row.extension) && fs.existsSync(file)) {
        const stat = fs.statSync(file);
        if (stat.size <= 15 * 1024 * 1024)
          image =
            'data:image/' +
            (row.extension === 'png' ? 'png' : 'jpeg') +
            ';base64,' +
            fs.readFileSync(file).toString('base64');
      }
      let review = row.data.review_text || normalize(row.data.raw);
      if (!row.data.review_text && row.data.input) {
        const saved = row.data.input;
        review =
          'Customer: ' +
          (row.data.invoice?.partner_id?.[1] || '#' + row.data.partner) +
          '\nReference: ' +
          saved.reference +
          '\nInvoice date: ' +
          saved.date +
          '\nCurrency: #' +
          saved.currency +
          '\nTotal: ' +
          saved.total +
          '\nPayment journal: \nPayment method: \nPayment date: \nPayment amount: ' +
          (row.data.invoice?.amount_residual ?? saved.total);
      }
      const kind = row.data.input?.kind || input.kind || row.data.source_kind;
      if (
        row.state === 'scanned' &&
        !row.data.simple_plan &&
        kind === 'in_invoice' &&
        !row.data.vendor_defaults_applied
      ) {
        review = vendorDefaults(review, row.data.raw, row.extension !== 'txt');
        row.data.review_text = review;
        row.data.vendor_defaults_applied = true;
        row.data.source_kind = kind;
        update(row, row.state, row.step, row.error);
      }
      review = paymentDefaults(review);
      if (row.state === 'scanned' && !row.data.simple_plan && kind === 'in_invoice') {
        const filled = fillVendorBlanks(review);
        if (filled !== review) {
          review = filled;
          row.data.review_text = review;
          update(row, row.state, row.step, row.error);
        }
      }
      const requested =
        row.data.input?.attach_image ?? row.data.simple_plan?.input?.attach_image ?? Boolean(image);
      return {
        image,
        has_image: Boolean(image),
        attach_image: Boolean(image) && requested,
        source_type: row.extension === 'txt' ? 'text' : 'image',
        missing: row.state === 'scanned' ? missing(review) : [],
        review_text: review,
        raw: row.data.raw,
      };
    },
    prepare: resolve,
    async commit(user, input, signal) {
      const row = job(user, input.id);
      const plan = row.data.simple_plan;
      if (
        !input.confirmed ||
        !plan ||
        input.token !== plan.token ||
        plan.state !== row.state ||
        Date.now() - plan.created > 1800000
      ) {
        throw new Error('Review the matches again before confirming.');
      }
      const { profile, check } = await api(user, plan.connection, signal);
      check();
      if (profile.revision !== plan.revision)
        throw new Error('Connection changed. Review the matches again.');
      const latest = job(user, row.id);
      if (latest.state !== row.state || latest.data.simple_plan?.token !== plan.token)
        throw new Error('Review changed. Check the latest matches before confirming.');
      let result = row;
      if (row.state === 'scanned') result = await invoke('createDraft', user, plan.input, signal);
      if (plan.post) {
        if (!result.data.total_matches) return result;
        result = await invoke('post', user, plan.payment, signal);
      }
      return result;
    },
  };
}

module.exports = { createSimpleReview };
