const { randomUUID } = require('node:crypto');

function createRouting({ db, client, owned, unlock, session, fetcher, onChange }) {
  db.exec(`CREATE TABLE IF NOT EXISTS expiry_customer_routes (
    profile_id TEXT NOT NULL REFERENCES expiry_connections(id) ON DELETE CASCADE,
    group_field TEXT NOT NULL, customer_id INTEGER NOT NULL, customer_name TEXT NOT NULL,
    chat_id TEXT NOT NULL, chat_name TEXT NOT NULL, chat_type TEXT NOT NULL,
    revision TEXT NOT NULL, stamp TEXT NOT NULL,
    PRIMARY KEY(profile_id,group_field,customer_id));`);
  const label = chat => String(chat.title || [chat.first_name, chat.last_name].filter(Boolean).join(' ') || chat.id).slice(0, 200);
  function context(userId, input) {
    const profile = owned(userId, input.id);
    const field = profile.schema.fields[input.field];
    if (field?.type !== 'many2one' || !/^[a-z_][a-z0-9_.]*$/.test(field.relation || '')) {
      throw new Error('Customer routing requires a relational Client/Customer field.');
    }
    return { profile, relation: field.relation };
  }
  function unchanged(userId, profile) {
    if (owned(userId, profile.id).revision !== profile.revision) throw new Error('Connection changed. Refresh and try again.');
  }
  function rows(profile, field) {
    return db.prepare('SELECT * FROM expiry_customer_routes WHERE profile_id=? AND group_field=? ORDER BY customer_name')
      .all(profile.id, field).map(row => ({ ...row, active: row.revision === profile.revision }));
  }
  const actions = {
    routes(userId, input) {
      const { profile } = context(userId, input);
      return rows(profile, input.field);
    },
    async customers(userId, input, signal) {
      const { profile, relation } = context(userId, input);
      const secrets = unlock(profile);
      try {
        const api = await client.odooClient(profile, secrets.odoo, signal, fetcher);
        const result = await api.call(relation, 'name_search', [], {
          name: String(input.query || '').trim().slice(0, 120), operator: 'ilike', limit: 50 });
        unchanged(userId, profile);
        if (!Array.isArray(result) || result.some(row => !Array.isArray(row) || !Number.isSafeInteger(row[0]))) {
          throw new Error('Odoo returned an invalid customer list.');
        }
        return result.map(row => ({ id: row[0], name: String(row[1]).slice(0, 200) }));
      } finally { secrets.odoo = ''; secrets.telegram = ''; }
    },
    async saveRoute(userId, input, signal) {
      const { profile, relation } = context(userId, input);
      if (input.revision !== profile.revision) throw new Error('Connection changed. Reopen the task before saving a route.');
      const customer = Number(input.customer_id);
      const chatId = String(input.chat_id || '').trim();
      if (!Number.isSafeInteger(customer) || customer <= 0 || !/^-?\d{1,20}$/.test(chatId)) {
        throw new Error('Choose a customer and enter a numeric Telegram chat ID.');
      }
      const secrets = unlock(profile);
      try {
        const api = await client.odooClient(profile, secrets.odoo, signal, fetcher);
        const records = await api.call(relation, 'read', [[customer]], { fields: ['display_name'] });
        if (records?.length !== 1 || records[0].id !== customer) throw new Error('Customer is not accessible in Odoo.');
        const chat = await client.telegram(secrets.telegram, 'getChat', { chat_id: chatId }, signal, fetcher);
        if (!Number.isSafeInteger(chat?.id) || String(chat.id) !== chatId) throw new Error('Telegram returned a different chat ID.');
        unchanged(userId, profile);
        db.prepare(`INSERT INTO expiry_customer_routes VALUES(?,?,?,?,?,?,?,?,?)
          ON CONFLICT(profile_id,group_field,customer_id) DO UPDATE SET
          customer_name=excluded.customer_name,chat_id=excluded.chat_id,chat_name=excluded.chat_name,
          chat_type=excluded.chat_type,revision=excluded.revision,stamp=excluded.stamp`)
          .run(profile.id, input.field, customer, String(records[0].display_name).slice(0, 200),
            chatId, label(chat), String(chat.type || 'group'), profile.revision, randomUUID());
        onChange(userId);
        return rows(profile, input.field);
      } finally { secrets.odoo = ''; secrets.telegram = ''; }
    },
    removeRoute(userId, input) {
      const { profile } = context(userId, input);
      db.prepare('DELETE FROM expiry_customer_routes WHERE profile_id=? AND group_field=? AND customer_id=?')
        .run(profile.id, input.field, Number(input.customer_id));
      onChange(userId);
      return rows(profile, input.field);
    },
  };
  return {
    actions,
    current(profile, field, message) {
      if (!message.route_stamp) return;
      const row = db.prepare('SELECT * FROM expiry_customer_routes WHERE profile_id=? AND group_field=? AND customer_id=?')
        .get(profile.id, field, Number(message.company));
      if (!row || row.stamp !== message.route_stamp || row.revision !== profile.revision) {
        throw new Error('Customer route changed. Run the task again to use the updated mapping.');
      }
    },
    async apply(userId, profile, spec, result, secrets, signal) {
      result.skipped = [];
      if (spec.delivery !== 'customers') {
        result.messages = result.messages.map(message => ({ ...message, chat_id: profile.chat_id,
          chat_name: 'Configured chat', chat_type: profile.schema.telegram_type }));
        return;
      }
      const mapped = new Map(rows(profile, spec.group_field).map(row => [String(row.customer_id), row]));
      const checked = new Map(); const destinations = new Map();
      for (const message of result.messages) {
        if (destinations.has(message.company)) continue;
        const row = mapped.get(message.company);
        let reason = !row ? 'No saved customer chat' : !row.active ? 'Connection changed; verify this mapping again' : '';
        if (!reason) {
          if (!checked.has(row.chat_id)) {
            try {
              const chat = await client.telegram(secrets.telegram, 'getChat', { chat_id: row.chat_id }, signal, fetcher);
              if (String(chat?.id) !== row.chat_id) throw new Error('Chat ID changed.');
              checked.set(row.chat_id, { chat_id: row.chat_id, chat_name: label(chat), chat_type: chat.type });
            } catch { checked.set(row.chat_id, null); }
          }
          if (!checked.get(row.chat_id)) reason = 'Telegram chat could not be verified';
        }
        destinations.set(message.company, reason ? null : { ...checked.get(row.chat_id), route_stamp: row.stamp });
        if (reason) result.skipped.push({ company: message.company, name: message.text.split('\n')[0], reason });
      }
      session(userId);
      result.messages = result.messages.filter(message => destinations.get(message.company))
        .map(message => ({ ...message, ...destinations.get(message.company) }));
    },
  };
}

module.exports = { createRouting };
