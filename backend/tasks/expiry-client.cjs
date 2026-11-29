const { createHash } = require('node:crypto');

const modelName = value => typeof value === 'string' && /^[a-z_][a-z0-9_.]*$/.test(value);
const clean = (value, size = 180) => String(value || '').replace(/\s+/g, ' ').trim().slice(0, size);
const hash = value => createHash('sha256').update(value).digest('hex');

function origin(value) {
  let url;
  try { url = new URL(value); } catch { throw new Error('Enter the Odoo HTTPS address.'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash
      || !['', '/'].includes(url.pathname)) throw new Error('Use an HTTPS origin, such as https://recruit.appeul.com.');
  return url.origin;
}

async function jsonRequest(url, body, signal, fetcher = fetch, allowHttpError = false) {
  let response;
  try {
    response = await fetcher(url, { method: 'POST', redirect: 'error',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(30000)]) : AbortSignal.timeout(30000) });
  } catch { throw new Error('Connection failed or timed out.'); }
  if (!response.ok && !allowHttpError) throw new Error('Remote service returned HTTP ' + response.status + '.');
  const reader = response.body?.getReader();
  if (!reader) throw new Error('Remote service returned no response.');
  let size = 0; const chunks = [];
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 8 * 1024 * 1024) throw new Error('Remote response is too large.');
      chunks.push(Buffer.from(value));
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch { throw new Error('Remote service returned an invalid or oversized response.'); }
  finally { await reader.cancel().catch(() => {}); }
}

async function odooClient(profile, secret, signal, fetcher = fetch) {
  const url = origin(profile.origin) + '/jsonrpc';
  let sequence = 0;
  async function rpc(service, method, args) {
    const result = await jsonRequest(url, { jsonrpc: '2.0', method: 'call',
      params: { service, method, args }, id: ++sequence }, signal, fetcher);
    if (result.error) {
      if (service === 'common' && method === 'authenticate') throw new Error('Odoo login failed. Check database, login, and password/API key.');
      const denied = /AccessDenied|AccessError/.test(result.error.data?.name || '');
      throw new Error(denied ? 'Odoo rejected the credentials or record access.' : 'Odoo rejected the API request. Check the model, fields, and filter.');
    }
    if (!Object.hasOwn(result, 'result')) throw new Error('Invalid Odoo JSON-RPC response.');
    return result.result;
  }
  const version = await rpc('common', 'version', []);
  if (Number(version.server_version_info?.[0]) !== 18) throw new Error('This expiry connection requires Odoo 18.0.');
  const uid = await rpc('common', 'authenticate', [profile.database, profile.login, secret, {}]);
  if (!Number.isInteger(uid) || uid <= 0) throw new Error('Odoo login failed. Check database, login, and password/API key.');
  return {
    call(model, method, args = [], kwargs = {}) {
      return rpc('object', 'execute_kw', [profile.database, uid, secret, model, method, args, kwargs]);
    },
  };
}

async function discover(client, requestedModel, actionId = 411) {
  let model = requestedModel;
  if (!model) {
    let actions;
    try { actions = await client.call('ir.actions.act_window', 'read', [[actionId]], { fields: ['res_model'] }); }
    catch { throw new Error('Could not read action ' + actionId + '. Enter the technical model name and test again.'); }
    model = actions[0]?.res_model;
  }
  if (!modelName(model)) throw new Error('Enter a valid Odoo technical model name.');
  const fields = await client.call(model, 'fields_get', [], { attributes: ['string', 'type', 'relation', 'store'] });
  if (!fields || typeof fields !== 'object' || Array.isArray(fields)) throw new Error('Odoo did not return model fields.');
  return { model, fields };
}

function dateAt(value, timezone) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: timezone,
    year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(value);
  const get = type => parts.find(part => part.type === type).value;
  return get('year') + '-' + get('month') + '-' + get('day');
}
function ordinal(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error('Odoo returned an invalid expiry date.');
  const stamp = Date.parse(value + 'T00:00:00Z');
  if (!Number.isFinite(stamp) || new Date(stamp).toISOString().slice(0, 10) !== value) throw new Error('Odoo returned an invalid expiry date.');
  return stamp / 86400000;
}

function specification(text, profile) {
  let spec;
  try { spec = JSON.parse(text); } catch { throw new Error('Choose the expiry task settings.'); }
  const fields = profile.schema.fields;
  if (spec.delivery && !['single', 'customers'].includes(spec.delivery)) throw new Error('Choose a valid delivery mode.');
  if (spec.delivery === 'customers' && fields[spec.group_field]?.type !== 'many2one') throw new Error('Customer delivery requires a relational Client/Customer field.');
  if (spec.revision !== profile.revision) throw new Error('Connection changed. Select the connection again, review the fields, and save the task.');
  if (!['many2one', 'char'].includes(fields[spec.group_field]?.type)
      || !['many2one', 'char'].includes(fields[spec.name_field]?.type)) throw new Error('Choose the Client/Customer and expatriate name fields.');
  if (spec.reference_field && !['char', 'integer'].includes(fields[spec.reference_field]?.type)) throw new Error('Choose a work permit/reference field or leave it blank.');
  if (!Array.isArray(spec.date_fields) || !spec.date_fields.length || spec.date_fields.length > 30
      || new Set(spec.date_fields).size !== spec.date_fields.length
      || spec.date_fields.some(name => !['date', 'datetime'].includes(fields[name]?.type))) throw new Error('Choose 1–30 expiry date fields.');
  if (!Number.isInteger(spec.days) || spec.days < 15 || spec.days > 365
      || typeof spec.include_overdue !== 'boolean') throw new Error('Choose an alert window of 15–365 days.');
  try { dateAt(new Date(), spec.timezone); } catch { throw new Error('Enter a valid timezone, such as Indian/Maldives.'); }
  if (typeof spec.timezone !== 'string' || !spec.timezone) throw new Error('Choose the date timezone.');
  if (!Array.isArray(spec.domain) || spec.domain.length > 20 || spec.domain.some(term =>
    !Array.isArray(term) || term.length !== 3 || !fields[term[0]]
    || !['=', '!=', 'in', 'not in', '>', '>=', '<', '<='].includes(term[1])
    || !([term[2]].flat().every(value => ['string', 'boolean', 'number'].includes(typeof value))))) {
    throw new Error('Record filter must be a JSON list of simple Odoo filter conditions.');
  }
  return spec;
}

async function scan(client, profile, spec, now = new Date()) {
  const today = dateAt(now, spec.timezone);
  const todayNumber = ordinal(today);
  const iso = day => new Date(day * 86400000).toISOString().slice(0, 10);
  const branches = spec.date_fields.map(name => {
    const datetime = profile.schema.fields[name].type === 'datetime';
    const upper = datetime ? iso(todayNumber + spec.days + 2) + ' 23:59:59' : iso(todayNumber + spec.days);
    const terms = [[name, '!=', false], [name, '<=', upper]];
    if (!spec.include_overdue) terms.push([name, '>=', datetime ? iso(todayNumber - 2) + ' 00:00:00' : today]);
    return [...Array(terms.length - 1).fill('&'), ...terms];
  });
  const dateDomain = [...Array(branches.length - 1).fill('|'), ...branches.flat()];
  const base = spec.date_fields.some(name => profile.schema.fields[name].store === false)
    ? [...spec.domain] : [...Array(spec.domain.length).fill('&'), ...spec.domain, ...dateDomain];
  const fields = [...new Set(['id', spec.group_field, spec.name_field, spec.reference_field, ...spec.date_fields].filter(Boolean))];
  let lastId = 0; let examined = 0; let count = 0;
  const companies = new Map();
  for (;;) {
    const domain = base.length ? ['&', ['id', '>', lastId], ...base] : [['id', '>', lastId]];
    const records = await client.call(profile.schema.model, 'search_read',
      [domain], { fields, order: 'id asc', limit: 500, context: { active_test: true } });
    if (!Array.isArray(records)) throw new Error('Odoo returned an invalid record list.');
    if (!records.length) break;
    for (const record of records) {
      if (!Number.isInteger(record.id) || record.id <= lastId) throw new Error('Odoo returned invalid record ordering.');
      lastId = record.id;
      if (++examined > 20000) throw new Error('Too many records. Narrow the record filter before sending.');
      const alerts = [];
      for (const name of spec.date_fields) {
        if (!record[name]) continue;
        let date = record[name];
        if (profile.schema.fields[name].type === 'datetime') {
          const stamp = new Date(String(date).replace(' ', 'T') + 'Z');
          if (!Number.isFinite(stamp.getTime())) throw new Error('Odoo returned an invalid expiry datetime.');
          date = dateAt(stamp, spec.timezone);
        }
        const days = ordinal(date) - todayNumber;
        if (days > spec.days || (days < 0 && !spec.include_overdue)) continue;
        const quantity = Math.abs(days) + (Math.abs(days) === 1 ? ' day' : ' days');
        const when = days < 0 ? quantity + ' overdue' : days === 0 ? 'expires today' : 'in ' + quantity;
        alerts.push({ days, line: '  • ' + clean(profile.schema.fields[name].string || name, 80) + ': ' + date + ' (' + when + ')' });
      }
      if (!alerts.length) continue;
      alerts.sort((a, b) => a.days - b.days);
      const company = record[spec.group_field];
      const key = Array.isArray(company) ? String(company[0]) : clean(company, 200) || 'unassigned';
      if (!companies.has(key)) companies.set(key, { key, name: clean(Array.isArray(company) ? company[1] : company, 200) || 'Unassigned client', people: [] });
      const person = record[spec.name_field];
      const name = clean(Array.isArray(person) ? person[1] : person) || 'Record ' + record.id;
      const reference = spec.reference_field ? clean(record[spec.reference_field], 100) : '';
      companies.get(key).people.push({ days: alerts[0].days,
        lines: [name + (reference ? ' · ' + reference : ''), ...alerts.map(item => item.line), ''] });
      count += alerts.length;
    }
    if (records.length < 500) break;
  }
  const messages = [];
  for (const company of [...companies.values()].sort((a, b) => a.name.localeCompare(b.name))) {
    company.people.sort((a, b) => a.days - b.days);
    const header = company.name + '\nExpiry reminders · ' + today + '\nNext ' + spec.days + ' days'
      + (spec.include_overdue ? ' + overdue' : '') + '\n\n';
    let text = header;
    const append = block => {
      if (text.length + block.length > 3500) { messages.push({ company: company.key, text: text.trim() }); text = header; }
      text += block;
    };
    for (const person of company.people) {
      let block = person.lines[0] + '\n';
      for (const line of person.lines.slice(1)) {
        if (header.length + block.length + line.length + 1 > 3500) {
          append(block); block = person.lines[0] + ' (continued)\n';
        }
        block += line + '\n';
      }
      append(block);
    }
    if (text !== header) messages.push({ company: company.key, text: text.trim() });
  }
  if (messages.length > 100 || messages.reduce((sum, message) => sum + message.text.length, 0) > 350000) {
    throw new Error('The report is too large. Narrow the record filter before sending.');
  }
  return { today, companies: companies.size, alerts: count, examined, messages };
}

async function telegram(token, method, body, signal, fetcher = fetch) {
  if (!/^\d{5,}:[A-Za-z0-9_-]{20,}$/.test(token)) throw new Error('Enter a valid Telegram bot token.');
  let result;
  try { result = await jsonRequest('https://api.telegram.org/bot' + token + '/' + method, body, signal, fetcher, true); }
  catch { throw new Error('Telegram connection failed; delivery may be uncertain.'); }
  if (!result.ok) {
    const error = new Error(({ 400: 'Telegram chat was not found. Check chat ID and start the bot.',
      401: 'Telegram bot token was rejected.', 403: 'Telegram cannot message this chat. Start the bot or grant access.',
      409: 'This bot uses a webhook. Enter the chat ID manually.', 429: 'Telegram rate limit reached. Try later.' })[result.error_code]
      || 'Telegram rejected the request.');
    error.definite = Number.isInteger(result.error_code) && result.error_code >= 400 && result.error_code < 500;
    throw error;
  }
  return result.result;
}

module.exports = { origin, odooClient, discover, specification, scan, telegram, hash };
