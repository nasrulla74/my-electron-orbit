function address(value) {
  let url;
  try { url = new URL(value); } catch { throw new Error('Enter the Odoo server address.'); }
  if ((url.protocol !== 'https:' && !(url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)))
      || url.username || url.password || url.search || url.hash || !['', '/'].includes(url.pathname)) {
    throw new Error('Use an HTTPS origin, or a local HTTP SSH tunnel address.');
  }
  return url.origin;
}

async function connect(profile, secret, signal, fetcher = fetch) {
  let uid; let counter = 0;
  async function rpc(service, method, args) {
    let response; let result;
    try {
      response = await fetcher(address(profile.origin) + '/jsonrpc', {
        method: 'POST', redirect: 'error', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', method: 'call', id: ++counter, params: { service, method, args } }),
        signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]),
      });
      if (!response.ok) throw new Error();
      const reader = response.body.getReader(); const chunks = []; let size = 0;
      try {
        for (;;) {
          const { done, value } = await reader.read(); if (done) break;
          size += value.byteLength; if (size > 8 * 1024 * 1024) throw new Error();
          chunks.push(Buffer.from(value));
        }
        result = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      } finally { await reader.cancel().catch(() => {}); }
    } catch { throw new Error('Odoo connection failed or returned an invalid response. A submitted write may have succeeded; inspect the import history before doing it again.'); }
    if (result.error) {
      const detail = typeof result.error.data?.message === 'string'
        ? result.error.data.message.split(secret).join('[redacted]').replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, 240) : '';
      const error = new Error('Odoo rejected ' + (service === 'object' ? args[3] + '.' + args[4] : method)
        + (detail ? ': ' + detail : '. Check access rights, required fields, accounting configuration and dates in Odoo.'));
      error.definite = true; throw error;
    }
    if (!Object.hasOwn(result, 'result')) throw new Error('Invalid Odoo response.');
    return result.result;
  }
  const version = await rpc('common', 'version', []);
  const major = Number(version.server_version_info?.[0]);
  if (![18, 19, 20].includes(major)) throw new Error('This invoice importer supports Odoo 18.0, 19.0 and 20.0.');
  uid = await rpc('common', 'authenticate', [profile.database, profile.login, secret, {}]);
  if (!Number.isSafeInteger(uid) || uid <= 0) throw new Error('Odoo login failed. Check database, login and password/API key.');
  const call = (model, method, args = [], kwargs = {}) => rpc('object', 'execute_kw', [profile.database, uid, secret, model, method, args, kwargs]);
  const users = await call('res.users', 'read', [[uid]], { fields: ['company_ids'] });
  const allowed = users[0]?.company_ids || [];
  return {
    version: major,
    allowed,
    call,
    company(id) {
      if (!allowed.includes(Number(id))) throw new Error('Choose an allowed Odoo company.');
      const context = { allowed_company_ids: [Number(id)] };
      return (model, method, args = [], kwargs = {}) => call(model, method, args, {
        ...kwargs, context: { ...context, ...kwargs.context, allowed_company_ids: context.allowed_company_ids },
      });
    },
  };
}

module.exports = { address, connect };
