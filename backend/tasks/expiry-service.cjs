const { DatabaseSync } = require('node:sqlite');
const { randomUUID } = require('node:crypto');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const client = require('./expiry-client.cjs');
const { createRouting } = require('./expiry-routing.cjs');

function createExpiryService({ app, ipcMain, auth, safeStorage, isTrustedRequest,
  onChange = () => {}, sleep = delay, dateNow = () => new Date() }, fetcher = fetch) {
  const db = new DatabaseSync(path.join(app.getPath('userData'), 'orbit.sqlite'));
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS expiry_connections (
      id TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id),
      name TEXT NOT NULL, origin TEXT NOT NULL, database_name TEXT NOT NULL,
      login TEXT NOT NULL, encrypted TEXT NOT NULL, chat_id TEXT NOT NULL,
      schema_json TEXT NOT NULL, revision TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS expiry_deliveries (
      id TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id),
      task_id TEXT NOT NULL, day TEXT NOT NULL, status TEXT NOT NULL,
      telegram_id TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL
    );
    UPDATE expiry_deliveries SET status='unknown' WHERE status='sending';`);
  const active = new Set();
  const nextSend = new Map();
  let closed = false;
  function session(userId) {
    if (closed) throw new Error('Expiry connections are closed.');
    if (auth.current()?.id !== userId) throw new Error('Sign in again to continue.');
  }
  function storage() {
    if (!safeStorage.isEncryptionAvailable() || safeStorage.getSelectedStorageBackend?.() === 'basic_text') {
      throw new Error('Secure credential storage is unavailable on this device.');
    }
  }
  function owned(userId, id) {
    session(userId);
    const row = db.prepare('SELECT * FROM expiry_connections WHERE id=? AND user_id=?').get(id, userId);
    if (!row) throw new Error('Odoo/Telegram connection not found.');
    return { ...row, database: row.database_name, schema: JSON.parse(row.schema_json) };
  }
  function unlock(row) {
    storage();
    try { return JSON.parse(safeStorage.decryptString(Buffer.from(row.encrypted, 'base64'))); }
    catch { throw new Error('Could not unlock credentials. Enter and save them again.'); }
  }
  function publicRow(row) {
    return { id: row.id, name: row.name, origin: row.origin, database: row.database_name,
      login: row.login, chat_id: row.chat_id, schema: JSON.parse(row.schema_json), revision: row.revision };
  }
  function validate(userId, profileId, text) {
    const profile = owned(userId, profileId);
    return { profile, spec: client.specification(text, profile) };
  }
  const routing = createRouting({ db, client, owned, unlock, session, fetcher, onChange });
  async function waitToSend(profile, secrets, signal) {
    const key = client.hash(secrets.telegram + ':' + profile.chat_id);
    const stamp = Date.now();
    const botKey = 'bot:' + client.hash(secrets.telegram);
    const due = Math.max(stamp, nextSend.get(key) || 0, nextSend.get(botKey) || 0);
    nextSend.set(botKey, due + 60);
    nextSend.set(key, due + (profile.schema.telegram_type === 'private' ? 1100 : 3200));
    if (due > stamp) await sleep(due - stamp, undefined, { signal });
  }
  async function report(userId, profileId, text, signal) {
    const { profile, spec } = validate(userId, profileId, text);
    const secrets = unlock(profile);
    try {
      const api = await client.odooClient(profile, secrets.odoo, signal, fetcher);
      const result = await client.scan(api, profile, spec, dateNow());
      await routing.apply(userId, profile, spec, result, secrets, signal);
      session(userId);
      if (owned(userId, profileId).revision !== profile.revision) throw new Error('Connection changed during the check. Review the task again.');
      return { profile, secrets, result };
    } catch (error) { secrets.odoo = ''; secrets.telegram = ''; throw error; }
  }
  const actions = {
    ...routing.actions,
    list(userId) {
      session(userId);
      return db.prepare('SELECT * FROM expiry_connections WHERE user_id=? ORDER BY name').all(userId).map(publicRow);
    },
    remove(userId, input) {
      owned(userId, input.id);
      db.prepare('DELETE FROM expiry_connections WHERE id=? AND user_id=?').run(input.id, userId);
      onChange(userId);
      return actions.list(userId);
    },
    async chats(userId, input, signal) {
      session(userId);
      const token = input.token || (input.id ? unlock(owned(userId, input.id)).telegram : '');
      const updates = await client.telegram(token, 'getUpdates', { limit: 50, timeout: 0 }, signal, fetcher);
      session(userId);
      if (!Array.isArray(updates)) throw new Error('Telegram returned an invalid chat list.');
      const chats = new Map();
      for (const update of updates) {
        const chat = (update.message || update.channel_post || update.my_chat_member)?.chat;
        if (chat) chats.set(String(chat.id), { id: String(chat.id), name: chat.title || [chat.first_name, chat.last_name].filter(Boolean).join(' '), type: chat.type });
      }
      return [...chats.values()];
    },
    async save(userId, input, signal) {
      session(userId); storage();
      const old = input.id ? owned(userId, input.id) : null;
      const profile = { name: String(input.name || '').trim(), origin: client.origin(input.origin),
        database: String(input.database || '').trim(), login: String(input.login || '').trim() };
      if (!profile.name || profile.name.length > 100 || !profile.database || profile.database.length > 100
          || !profile.login || profile.login.length > 200) throw new Error('Enter the connection name, Odoo database, and login.');
      if (typeof input.secret !== 'string' || typeof input.token !== 'string'
          || input.secret.length > 2000 || input.token.length > 300) throw new Error('Enter valid credentials.');
      const previous = old ? unlock(old) : {};
      if (!input.secret && old && (old.origin !== profile.origin || old.database !== profile.database || old.login !== profile.login)) {
        throw new Error('Enter the Odoo password/API key again when changing the host, database, or login.');
      }
      const secrets = { odoo: input.secret || previous.odoo || '', telegram: input.token || previous.telegram || '' };
      if (!secrets.odoo || !secrets.telegram) throw new Error('Enter the Odoo password/API key and Telegram bot token.');
      const chatId = String(input.chat_id || '').trim();
      if (!/^(?:-?\d{1,20}|@[A-Za-z0-9_]{5,})$/.test(chatId)) throw new Error('Enter the Telegram chat ID.');
      const action = Number(input.action_id || 411);
      if (!Number.isInteger(action) || action <= 0) throw new Error('Enter a valid Odoo action number.');
      try {
        const api = await client.odooClient(profile, secrets.odoo, signal, fetcher);
        const schema = await client.discover(api, String(input.model || '').trim(), action);
        await client.telegram(secrets.telegram, 'getMe', {}, signal, fetcher);
        const chat = await client.telegram(secrets.telegram, 'getChat', { chat_id: chatId }, signal, fetcher);
        if (!Number.isSafeInteger(chat?.id) || !chat.id) throw new Error('Telegram did not return a valid chat ID.');
        schema.telegram_type = chat.type;
        session(userId);
        const id = old?.id || randomUUID();
        const encrypted = safeStorage.encryptString(JSON.stringify(secrets)).toString('base64');
        const revision = randomUUID();
        db.prepare(`INSERT INTO expiry_connections VALUES(?,?,?,?,?,?,?,?,?,?)
          ON CONFLICT(id) DO UPDATE SET name=excluded.name,origin=excluded.origin,
          database_name=excluded.database_name,login=excluded.login,encrypted=excluded.encrypted,
          chat_id=excluded.chat_id,schema_json=excluded.schema_json,revision=excluded.revision`)
          .run(id, userId, profile.name, profile.origin, profile.database, profile.login,
            encrypted, String(chat.id), JSON.stringify(schema), revision);
        onChange(userId);
        return actions.list(userId);
      } finally { secrets.odoo = ''; secrets.telegram = ''; previous.odoo = ''; previous.telegram = ''; }
    },
    async preview(userId, input, signal) {
      const value = await report(userId, input.id, input.spec, signal);
      value.secrets.odoo = ''; value.secrets.telegram = '';
      return value.result;
    },
    async testTelegram(userId, input, signal) {
      const profile = owned(userId, input.id);
      const secrets = unlock(profile);
      try {
        await waitToSend(profile, secrets, signal);
        session(userId);
        await client.telegram(secrets.telegram, 'sendMessage', { chat_id: profile.chat_id,
          text: 'Orbit: Telegram connection test succeeded.', disable_web_page_preview: true }, signal, fetcher);
        session(userId);
        return { sent: true };
      } finally { secrets.odoo = ''; secrets.telegram = ''; }
    },
  };
  for (const [name, action] of Object.entries(actions)) {
    ipcMain.handle(`expiry:${name}`, async (event, input = {}) => {
      if (!isTrustedRequest(event)) return { error: 'Untrusted request.' };
      const controller = new AbortController(); active.add(controller);
      const timeout = setTimeout(() => controller.abort(), 180000);
      try {
        const user = auth.current();
        if (!user) throw new Error('Sign in to manage expiry checks.');
        return { data: await action(user.id, input, controller.signal) };
      } catch (error) { return { error: error.message || 'Expiry request failed.' }; }
      finally { clearTimeout(timeout); active.delete(controller); }
    });
  }
  return {
    validate,
    async execute(task, signal, onDelta) {
      const value = await report(task.user_id, task.model, task.prompt, signal);
      const { profile, secrets, result } = value;
      let uncertain = result.skipped.length > 0;
      const spec = client.specification(task.prompt, profile);
      try {
        onDelta('Expiry check: ' + result.today + '\n' + result.alerts + ' expiry dates across ' + result.companies + ' clients.\n\n');
        for (const row of result.skipped) onDelta('Skipped: ' + row.name + ' · ' + row.reason + '\n');
        if (!result.messages.length) onDelta('No deliverable expiry reports. No Telegram message sent.\n');
        for (const message of result.messages) {
          session(task.user_id);
          if (signal.aborted) throw new Error('Expiry task stopped.');
          if (owned(task.user_id, task.model).revision !== profile.revision) throw new Error('Connection changed. Task stopped.');
          const id = client.hash(JSON.stringify([task.user_id, task.id, profile.id, message.chat_id, result.today, message.company, message.text]));
          const delivery = db.prepare('SELECT status FROM expiry_deliveries WHERE id=?').get(id);
          onDelta('Destination: ' + message.chat_name + ' (' + message.chat_id + ')\n' + message.text + '\n');
          if (delivery?.status === 'sent') { onDelta('Already sent today; skipped.\n\n'); continue; }
          if (['unknown', 'sending'].includes(delivery?.status)) {
            uncertain = true;
            onDelta('Delivery uncertain. Check Telegram; this message was not resent.\n\n');
            continue;
          }
          await waitToSend({ ...profile, chat_id: message.chat_id, schema: { telegram_type: message.chat_type } }, secrets, signal);
          routing.current(profile, spec.group_field, message);
          session(task.user_id);
          if (signal.aborted || owned(task.user_id, task.model).revision !== profile.revision) throw new Error('Connection changed or task stopped before sending.');
          db.prepare(`INSERT INTO expiry_deliveries(id,user_id,task_id,day,status,updated_at) VALUES(?,?,?,?,'sending',?)
            ON CONFLICT(id) DO UPDATE SET status='sending',updated_at=excluded.updated_at`)
            .run(id, task.user_id, task.id, result.today, new Date().toISOString());
          try {
            const sent = await client.telegram(secrets.telegram, 'sendMessage', { chat_id: message.chat_id,
              text: message.text, disable_web_page_preview: true }, signal, fetcher);
            if (!Number.isSafeInteger(sent?.message_id) || sent.message_id <= 0) throw new Error('Telegram did not confirm message delivery.');
            if (closed) throw new Error('Orbit closed during delivery.');
            db.prepare("UPDATE expiry_deliveries SET status='sent',telegram_id=?,updated_at=? WHERE id=?")
              .run(String(sent.message_id), new Date().toISOString(), id);
            onDelta('Sent to Telegram.\n\n');
          } catch (error) {
            if (!closed) db.prepare('UPDATE expiry_deliveries SET status=?,updated_at=? WHERE id=?')
              .run(error.definite ? 'failed' : 'unknown', new Date().toISOString(), id);
            if (spec.delivery === 'customers' && !signal.aborted && !closed) {
              uncertain = true;
              onDelta('Delivery failed: ' + (error.definite ? error.message : 'Delivery uncertain; check Telegram. This message will not be automatically resent.') + '\n\n');
              continue;
            }
            throw new Error(error.definite ? error.message : 'Telegram delivery is uncertain. Check Telegram before retrying. Orbit will not automatically resend this message.');
          }
        }
        return uncertain ? 'incomplete' : 'completed';
      } finally { secrets.odoo = ''; secrets.telegram = ''; }
    },
    cancelAll() { for (const controller of active) controller.abort(); },
    close() { if (closed) return; this.cancelAll(); closed = true; db.close(); },
  };
}

module.exports = { createExpiryService };
