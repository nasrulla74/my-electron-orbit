const { DatabaseSync } = require('node:sqlite');
const { randomUUID } = require('node:crypto');
const path = require('node:path');

const PROVIDERS = [
  {
    id: 'openai',
    name: 'OpenAI',
    url: 'https://api.openai.com/v1/models',
  },
  {
    id: 'xai',
    name: 'Grok (xAI)',
    url: 'https://api.x.ai/v1/models',
  },
  {
    id: 'anthropic',
    name: 'Anthropic',
    url: 'https://api.anthropic.com/v1/models',
  },
  {
    id: 'gemini',
    name: 'Google Gemini',
    url: 'https://generativelanguage.googleapis.com/v1beta/models',
  },
];

function registerAI(
  { app, ipcMain, safeStorage, auth, isTrustedRequest, onConnectionChanged = () => {} },
  fetcher = fetch,
) {
  const db = new DatabaseSync(path.join(app.getPath('userData'), 'orbit.sqlite'));

  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS ai_connections (
      user_id INTEGER NOT NULL REFERENCES users(id),
      provider TEXT NOT NULL,
      encrypted_key TEXT NOT NULL,
      revision TEXT NOT NULL,
      models_json TEXT NOT NULL DEFAULT '[]',
      selected_model TEXT NOT NULL DEFAULT '',
      checked_at TEXT NOT NULL DEFAULT '',
      PRIMARY KEY(user_id, provider)
    );
  `);

  const active = new Map();

  function getRow(userId, provider) {
    return db
      .prepare(
        `
      SELECT * FROM ai_connections
      WHERE user_id = ? AND provider = ?
    `,
      )
      .get(userId, provider);
  }

  function publicRows(userId) {
    return PROVIDERS.map((provider) => {
      const saved = getRow(userId, provider.id);

      return {
        id: provider.id,
        name: provider.name,
        configured: !!saved,
        models: saved ? JSON.parse(saved.models_json) : [],
        selectedModel: saved?.selected_model || '',
        checkedAt: saved?.checked_at || '',
      };
    });
  }

  function storageReady() {
    if (
      !safeStorage.isEncryptionAvailable() ||
      safeStorage.getSelectedStorageBackend?.() === 'basic_text'
    ) {
      throw new Error('Secure key storage is unavailable on this device.');
    }
  }

  function checkSession(userId) {
    if (auth.current()?.id !== userId) {
      throw new Error('Sign in again to continue.');
    }
  }

  function stop(userId, provider) {
    active.get(`${userId}:${provider}`)?.abort();
  }

  async function modelsFor(provider, key, signal) {
    const headers = { Accept: 'application/json' };

    if (provider.id === 'anthropic') {
      headers['x-api-key'] = key;
      headers['anthropic-version'] = '2023-06-01';
    } else if (provider.id === 'gemini') {
      headers['x-goog-api-key'] = key;
    } else {
      headers.Authorization = `Bearer ${key}`;
    }

    const models = new Map();
    let cursor = '';

    for (let page = 0; page < 10; page++) {
      const url = new URL(provider.url);

      if (provider.id === 'anthropic') {
        url.searchParams.set('limit', '100');
        if (cursor) url.searchParams.set('after_id', cursor);
      }

      if (provider.id === 'gemini') {
        url.searchParams.set('pageSize', '100');
        if (cursor) url.searchParams.set('pageToken', cursor);
      }

      let response;

      try {
        response = await fetcher(url.href, {
          headers,
          signal,
          redirect: 'error',
        });
      } catch {
        throw new Error(
          signal.aborted
            ? 'Connection test canceled or timed out.'
            : 'Could not reach the provider. Check your network connection.',
        );
      }

      if (!response.ok) {
        const reason = {
          401: 'API key was rejected.',
          403: 'API key lacks access.',
          429: 'Provider rate limit or quota reached.',
        }[response.status];

        throw new Error(reason || `Provider returned HTTP ${response.status}.`);
      }

      let data;

      try {
        data = await response.json();
      } catch {
        throw new Error('Provider returned an invalid model list.');
      }

      const entries = provider.id === 'gemini' ? data.models : data.data;

      if (!Array.isArray(entries)) {
        throw new Error('Provider returned an invalid model list.');
      }

      for (const entry of entries) {
        if (
          provider.id === 'gemini' &&
          !entry.supportedGenerationMethods?.includes('generateContent')
        ) {
          continue;
        }

        const id = provider.id === 'gemini' ? entry.name : entry.id;

        if (typeof id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,199}$/.test(id)) {
          continue;
        }

        const label = entry.display_name || entry.displayName || id;

        models.set(id, {
          id,
          name: String(label).slice(0, 200),
        });
      }

      const next =
        provider.id === 'gemini'
          ? data.nextPageToken
          : provider.id === 'anthropic' && data.has_more
            ? data.last_id
            : '';

      if (!next) {
        return [...models.values()].sort((a, b) => a.id.localeCompare(b.id));
      }

      if (typeof next !== 'string' || next === cursor || next.length > 4096) {
        break;
      }

      cursor = next;
    }

    throw new Error('Model listing exceeded its page limit. No partial list was saved.');
  }

  const actions = {
    list: async (userId) => publicRows(userId),

    save: async (userId, input, provider) => {
      const key = typeof input.apiKey === 'string' ? input.apiKey.trim() : '';

      if (!/^[\x21-\x7e]{16,2048}$/.test(key)) {
        throw new Error('Enter a valid API key.');
      }

      storageReady();

      let encrypted;

      try {
        encrypted = safeStorage.encryptString(key).toString('base64');
      } catch {
        throw new Error('Could not securely store the API key.');
      }

      stop(userId, provider.id);
      onConnectionChanged(userId, provider.id);

      db.prepare(
        `
        INSERT INTO ai_connections (
          user_id, provider, encrypted_key, revision
        ) VALUES (?, ?, ?, ?)
        ON CONFLICT(user_id, provider) DO UPDATE SET
          encrypted_key = excluded.encrypted_key,
          revision = excluded.revision,
          models_json = '[]',
          selected_model = '',
          checked_at = ''
      `,
      ).run(userId, provider.id, encrypted, randomUUID());

      return publicRows(userId);
    },

    remove: async (userId, input, provider) => {
      stop(userId, provider.id);
      onConnectionChanged(userId, provider.id);

      db.prepare(
        `
        DELETE FROM ai_connections
        WHERE user_id = ? AND provider = ?
      `,
      ).run(userId, provider.id);

      return publicRows(userId);
    },

    select: async (userId, input, provider) => {
      const saved = getRow(userId, provider.id);

      if (!saved || !JSON.parse(saved.models_json).some((model) => model.id === input.model)) {
        throw new Error('Test the connection and choose a listed model.');
      }

      db.prepare(
        `
        UPDATE ai_connections SET selected_model = ?
        WHERE user_id = ? AND provider = ?
      `,
      ).run(input.model, userId, provider.id);

      return publicRows(userId);
    },

    test: async (userId, input, provider) => {
      const saved = getRow(userId, provider.id);

      if (!saved) throw new Error('Save an API key first.');

      storageReady();

      const token = `${userId}:${provider.id}`;

      if (active.has(token)) {
        throw new Error('A connection test is already running.');
      }

      let key;

      try {
        key = safeStorage.decryptString(Buffer.from(saved.encrypted_key, 'base64'));
      } catch {
        throw new Error('Could not unlock the saved key. Enter it again.');
      }

      const controller = new AbortController();
      active.set(token, controller);

      const timer = setTimeout(() => controller.abort(), 30000);

      try {
        const models = await modelsFor(provider, key, controller.signal);

        checkSession(userId);

        if (controller.signal.aborted || getRow(userId, provider.id)?.revision !== saved.revision) {
          throw new Error('Connection changed. Test it again.');
        }

        if (!models.length) {
          throw new Error('The provider returned no available models.');
        }

        const selected = models.some((model) => model.id === saved.selected_model)
          ? saved.selected_model
          : '';

        db.prepare(
          `
          UPDATE ai_connections
          SET models_json = ?, selected_model = ?, checked_at = ?
          WHERE user_id = ? AND provider = ? AND revision = ?
        `,
        ).run(
          JSON.stringify(models),
          selected,
          new Date().toISOString(),
          userId,
          provider.id,
          saved.revision,
        );

        return publicRows(userId);
      } finally {
        clearTimeout(timer);
        active.delete(token);
        key = '';
      }
    },
  };

  for (const [method, action] of Object.entries(actions)) {
    ipcMain.handle(`ai:${method}`, async (event, input = {}) => {
      if (!isTrustedRequest(event)) {
        return { error: 'Untrusted request.' };
      }

      try {
        const user = auth.current();

        if (!user) {
          throw new Error('Sign in to manage AI connections.');
        }

        const provider = PROVIDERS.find((value) => value.id === input?.provider);

        if (method !== 'list' && !provider) {
          throw new Error('Choose a supported provider.');
        }

        return { data: await action(user.id, input, provider) };
      } catch (error) {
        return {
          error: error.message || 'AI connection request failed.',
        };
      }
    });
  }

  function getConnection(userId, provider, model) {
    if (auth.current()?.id !== userId) {
      throw new Error('Sign in again to continue.');
    }

    if (!PROVIDERS.some((value) => value.id === provider)) {
      throw new Error('Choose a supported provider.');
    }

    storageReady();

    const saved = db
      .prepare(
        `
      SELECT * FROM ai_connections
      WHERE user_id = ? AND provider = ?
    `,
      )
      .get(userId, provider);

    const selected = model || saved?.selected_model;

    if (
      !saved ||
      !selected ||
      !JSON.parse(saved.models_json).some((value) => value.id === selected)
    ) {
      throw new Error(
        'Open Profile settings → APIs & AI models, test the provider, and select an available text model.',
      );
    }

    try {
      return {
        provider,
        model: selected,
        key: safeStorage.decryptString(Buffer.from(saved.encrypted_key, 'base64')),
      };
    } catch {
      throw new Error('Could not unlock the provider key. Save it again.');
    }
  }

  function cancelAll() {
    for (const controller of active.values()) {
      controller.abort();
    }
  }

  return {
    cancelAll,
    getConnection,
    close() {
      cancelAll();
      db.close();
    },
  };
}

module.exports = { registerAI };
