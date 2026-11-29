const { DatabaseSync } = require('node:sqlite');
const { randomUUID } = require('node:crypto');
const path = require('node:path');
const { streamReply } = require('./chat-provider.cjs');

function registerChat(
  { app, ipcMain, auth, ai, isTrustedRequest, getWindow },
  stream = streamReply,
) {
  const db = new DatabaseSync(path.join(app.getPath('userData'), 'orbit.sqlite'));

  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS chat_threads (
      id TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id),
      title TEXT NOT NULL,
      provider TEXT NOT NULL,
      model TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS chat_messages (
      id TEXT PRIMARY KEY,
      thread_id TEXT NOT NULL
        REFERENCES chat_threads(id) ON DELETE CASCADE,
      role TEXT NOT NULL,
      content TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL,
      error TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS chat_owner
      ON chat_threads(user_id, updated_at);

    CREATE INDEX IF NOT EXISTS chat_thread_messages
      ON chat_messages(thread_id);

    UPDATE chat_messages
    SET status = 'interrupted',
        error = 'Orbit closed before this reply finished.'
    WHERE status = 'streaming';
  `);

  const jobs = new Map();

  function messages(id) {
    return db
      .prepare(
        `
      SELECT * FROM chat_messages
      WHERE thread_id = ?
      ORDER BY rowid
    `,
      )
      .all(id);
  }

  function owned(userId, id) {
    if (typeof id !== 'string') {
      throw new Error('Choose a conversation.');
    }

    const thread = db
      .prepare(
        `
      SELECT * FROM chat_threads
      WHERE id = ? AND user_id = ?
    `,
      )
      .get(id, userId);

    if (!thread) throw new Error('Conversation not found.');

    return thread;
  }

  function emit(job, message) {
    const window = getWindow();

    if (
      auth.current()?.id === job.userId &&
      window &&
      !window.isDestroyed() &&
      !window.webContents.isDestroyed()
    ) {
      window.webContents.send('chat:update', {
        threadId: job.threadId,
        message,
      });
    }
  }

  function persist(job, status, error = '') {
    db.prepare(
      `
      UPDATE chat_messages
      SET content = ?, status = ?, error = ?
      WHERE id = ?
    `,
    ).run(job.text, status, error, job.messageId);

    db.prepare(
      `
      UPDATE chat_threads SET updated_at = ?
      WHERE id = ?
    `,
    ).run(new Date().toISOString(), job.threadId);

    emit(job, db.prepare('SELECT * FROM chat_messages WHERE id = ?').get(job.messageId));
  }

  function finish(job, status, error = '') {
    if (job.finished) return;

    job.finished = true;
    clearTimeout(job.timer);
    job.controller.abort();

    persist(job, status, error);
    jobs.delete(job.userId);
  }

  async function generate(job, connection, context) {
    try {
      const status = await stream({
        ...connection,
        messages: context,
        signal: job.controller.signal,

        onDelta(text) {
          if (job.finished || typeof text !== 'string') return;

          if (job.text.length + text.length > 500000) {
            throw new Error('Provider reply exceeded the size limit.');
          }

          job.text += text;

          if (Date.now() - job.lastSave > 100) {
            job.lastSave = Date.now();
            persist(job, 'streaming');
          }
        },
      });

      if (!job.finished) {
        finish(job, job.text ? status : 'failed', job.text ? '' : 'Provider returned no text.');
      }
    } catch (error) {
      if (!job.finished) {
        finish(job, 'failed', error.message || 'Generation failed.');
      }
    } finally {
      connection.key = '';
    }
  }

  const actions = {
    list(userId) {
      return db
        .prepare(
          `
        SELECT * FROM chat_threads
        WHERE user_id = ?
        ORDER BY updated_at DESC
        LIMIT 100
      `,
        )
        .all(userId)
        .map((thread) => ({
          ...thread,
          running: jobs.get(userId)?.threadId === thread.id,
        }));
    },

    get(userId, input) {
      const thread = owned(userId, input.id);

      return {
        thread,
        messages: messages(thread.id),
        running: jobs.get(userId)?.threadId === thread.id,
      };
    },

    stop(userId, input) {
      owned(userId, input.id);

      const job = jobs.get(userId);

      if (job?.threadId === input.id) {
        finish(job, 'stopped');
      }

      return { stopped: true };
    },

    send(userId, input) {
      if (jobs.has(userId)) {
        throw new Error('Stop or finish the current reply first.');
      }

      const text = typeof input.text === 'string' ? input.text.trim() : '';

      if (!text || text.length > 16000) {
        throw new Error('Enter a message of 1–16,000 characters.');
      }

      let thread = input.id ? owned(userId, input.id) : null;

      const connection = ai.getConnection(
        userId,
        thread?.provider || input.provider,
        thread?.model,
      );

      const history = thread ? messages(thread.id) : [];

      if (history.length >= 200) {
        throw new Error('Start a new chat to continue beyond 100 turns.');
      }

      const context = [];

      for (const message of history) {
        if (message.role === 'user') {
          context.push({
            role: 'user',
            content: message.content,
          });
        } else if (
          message.role === 'assistant' &&
          message.content.trim() &&
          ['completed', 'stopped', 'incomplete', 'interrupted', 'failed'].includes(message.status)
        ) {
          context.push({
            role: 'assistant',
            content: message.content,
          });
        }
      }

      context.push({ role: 'user', content: text });

      const contextSize = context.reduce((total, message) => total + message.content.length, 0);

      if (contextSize > 120000) {
        throw new Error('Conversation is too long. Start a new chat.');
      }

      const now = new Date().toISOString();
      const messageId = randomUUID();

      db.exec('BEGIN');

      try {
        if (!thread) {
          thread = {
            id: randomUUID(),
            title: text.replace(/\s+/g, ' ').slice(0, 70),
            provider: connection.provider,
            model: connection.model,
          };

          db.prepare(
            `
            INSERT INTO chat_threads
            VALUES (?, ?, ?, ?, ?, ?, ?)
          `,
          ).run(thread.id, userId, thread.title, thread.provider, thread.model, now, now);
        }

        db.prepare(
          `
          INSERT INTO chat_messages (
            id, thread_id, role, content, status, created_at
          ) VALUES (?, ?, ?, ?, ?, ?)
        `,
        ).run(randomUUID(), thread.id, 'user', text, 'completed', now);

        db.prepare(
          `
          INSERT INTO chat_messages (
            id, thread_id, role, status, created_at
          ) VALUES (?, ?, ?, ?, ?)
        `,
        ).run(messageId, thread.id, 'assistant', 'streaming', now);

        db.prepare(
          `
          UPDATE chat_threads SET updated_at = ?
          WHERE id = ?
        `,
        ).run(now, thread.id);

        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }

      const job = {
        userId,
        threadId: thread.id,
        provider: thread.provider,
        messageId,
        text: '',
        lastSave: 0,
        finished: false,
        controller: new AbortController(),
      };

      jobs.set(userId, job);

      job.timer = setTimeout(() => {
        finish(job, 'failed', 'Request timed out. Partial reply retained.');
      }, 180000);

      void generate(job, connection, context);

      return { id: thread.id };
    },
  };

  for (const [name, action] of Object.entries(actions)) {
    ipcMain.handle(`chat:${name}`, async (event, input = {}) => {
      if (!isTrustedRequest(event)) {
        return { error: 'Untrusted request.' };
      }

      try {
        const user = auth.current();

        if (!user) throw new Error('Sign in to use Chat.');

        return { data: action(user.id, input) };
      } catch (error) {
        return {
          error: error.message || 'Chat request failed.',
        };
      }
    });
  }

  function cancelAll() {
    for (const job of [...jobs.values()]) {
      finish(job, 'stopped');
    }
  }

  return {
    cancelAll,

    cancelProvider(userId, provider) {
      const job = jobs.get(userId);

      if (job?.provider === provider) {
        finish(job, 'stopped');
      }
    },

    close() {
      cancelAll();
      db.close();
    },
  };
}

module.exports = { registerChat };
