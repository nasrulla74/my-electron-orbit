const { DatabaseSync } = require('node:sqlite');
const { randomUUID } = require('node:crypto');

function createTaskEngine({
  filename,
  currentUser,
  execute,
  validateConnection,
  now = Date.now,
  timeoutMs = 180000,
  timeoutForTask = () => timeoutMs,
}) {
  const db = new DatabaseSync(filename);

  db.exec(`
    PRAGMA journal_mode=WAL;
    PRAGMA foreign_keys=ON;

    CREATE TABLE IF NOT EXISTS scheduled_tasks (
      id TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id),
      title TEXT NOT NULL,
      prompt TEXT NOT NULL,
      provider TEXT NOT NULL,
      model TEXT NOT NULL,
      kind TEXT NOT NULL CHECK(kind IN ('once','interval')),
      minutes INTEGER NOT NULL,
      start_at INTEGER NOT NULL,
      next_at INTEGER,
      enabled INTEGER NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS scheduled_task_runs (
      id TEXT PRIMARY KEY,
      task_id TEXT NOT NULL
        REFERENCES scheduled_tasks(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id),
      trigger TEXT NOT NULL,
      scheduled_for INTEGER,
      status TEXT NOT NULL,
      started_at INTEGER NOT NULL,
      finished_at INTEGER,
      output TEXT NOT NULL DEFAULT '',
      error TEXT NOT NULL DEFAULT '',
      snapshot_json TEXT NOT NULL,
      UNIQUE(task_id, scheduled_for)
    );

    CREATE INDEX IF NOT EXISTS task_due
      ON scheduled_tasks(user_id, enabled, next_at);

    CREATE INDEX IF NOT EXISTS task_history
      ON scheduled_task_runs(task_id, started_at);
  `);

  db.prepare(
    `
    UPDATE scheduled_task_runs
    SET status='interrupted', finished_at=?,
      error='Orbit closed before this run finished. Partial output retained; not retried automatically.'
    WHERE status='running'
  `,
  ).run(now());

  let active = null;
  let closed = false;

  function session(userId) {
    if (closed) throw new Error('Task scheduler is closed.');
    if (currentUser()?.id !== userId) {
      throw new Error('Sign in again to continue.');
    }
  }

  function owned(userId, id) {
    session(userId);

    const row = db
      .prepare(
        `
      SELECT * FROM scheduled_tasks
      WHERE id=? AND user_id=?
    `,
      )
      .get(id, userId);

    if (!row) throw new Error('Scheduled task not found.');
    return row;
  }

  function finish(job, status, error = '') {
    if (job.finished) return;

    job.finished = true;
    clearTimeout(job.timer);
    job.controller.abort();

    db.prepare(
      `
      UPDATE scheduled_task_runs
      SET status=?, finished_at=?, output=?, error=?
      WHERE id=?
    `,
    ).run(status, now(), job.output, error.slice(0, 1000), job.id);

    if (active === job) active = null;
  }

  function start(task, trigger) {
    session(task.user_id);

    if (active) {
      throw new Error('A scheduled task is already running. Stop it or wait.');
    }

    const stamp = now();
    const id = randomUUID();

    db.exec('BEGIN IMMEDIATE');

    try {
      if (trigger === 'schedule') {
        const interval = task.minutes * 60000;
        const next =
          task.kind === 'once'
            ? null
            : task.next_at + (Math.floor((stamp - task.next_at) / interval) + 1) * interval;

        db.prepare(
          `
          UPDATE scheduled_tasks
          SET next_at=?, enabled=?, updated_at=?
          WHERE id=?
        `,
        ).run(next, task.kind === 'once' ? 0 : 1, stamp, task.id);
      }

      db.prepare(
        `
        INSERT INTO scheduled_task_runs (
          id, task_id, user_id, trigger, scheduled_for,
          status, started_at, snapshot_json
        )
        VALUES (?, ?, ?, ?, ?, 'running', ?, ?)
      `,
      ).run(
        id,
        task.id,
        task.user_id,
        trigger,
        trigger === 'schedule' ? task.next_at : null,
        stamp,
        JSON.stringify({
          title: task.title,
          prompt: task.prompt,
          provider: task.provider,
          model: task.model,
        }),
      );

      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }

    const job = {
      id,
      taskId: task.id,
      userId: task.user_id,
      provider: task.provider,
      output: '',
      finished: false,
      savedAt: stamp,
      controller: new AbortController(),
    };

    active = job;

    job.timer = setTimeout(
      () => finish(job, 'failed', 'Run timed out. Partial output retained.'),
      timeoutForTask(task),
    );

    job.done = (async () => {
      try {
        const status = await execute(task, job.controller.signal, (text) => {
          if (job.finished || typeof text !== 'string') return;

          if (job.output.length + text.length > 500000) {
            throw new Error('Task output exceeded the size limit.');
          }

          job.output += text;

          if (now() - job.savedAt >= 250) {
            job.savedAt = now();

            db.prepare(
              `
                UPDATE scheduled_task_runs SET output=? WHERE id=?
              `,
            ).run(job.output, id);
          }
        });

        if (!job.finished) {
          finish(
            job,
            job.output ? (status === 'incomplete' ? 'incomplete' : 'completed') : 'failed',
            job.output ? '' : 'Provider returned no text.',
          );
        }
      } catch (error) {
        if (!job.finished) {
          finish(job, 'failed', error.message || 'Task failed.');
        }
      }
    })();

    return { id, taskId: task.id };
  }

  const actions = {
    list(userId) {
      session(userId);

      return db
        .prepare(
          `
        SELECT t.*, (
          SELECT status FROM scheduled_task_runs r
          WHERE r.task_id=t.id
          ORDER BY r.rowid DESC LIMIT 1
        ) AS last_status
        FROM scheduled_tasks t
        WHERE user_id=?
        ORDER BY created_at DESC
      `,
        )
        .all(userId)
        .map((row) => ({
          ...row,
          enabled: Boolean(row.enabled),
          running: active?.taskId === row.id,
        }));
    },

    save(userId, input) {
      session(userId);

      if (input.id) owned(userId, input.id);

      if (active && active.taskId === input.id) {
        throw new Error('Stop the running task before editing it.');
      }

      const title = typeof input.title === 'string' ? input.title.trim() : '';
      const prompt = typeof input.prompt === 'string' ? input.prompt.trim() : '';

      if (!title || title.length > 100 || !prompt || prompt.length > 16000) {
        throw new Error('Enter a title of 1–100 characters and a prompt of 1–16,000 characters.');
      }

      if (!['once', 'interval'].includes(input.kind) || typeof input.enabled !== 'boolean') {
        throw new Error('Choose a schedule and enabled state.');
      }

      const startAt = Number(input.start_at);
      const minutes = input.kind === 'interval' ? Number(input.minutes) : 0;

      if (
        !Number.isSafeInteger(startAt) ||
        startAt < now() + 1000 ||
        startAt > now() + 5 * 366 * 86400000
      ) {
        throw new Error('Choose a future start time within five years.');
      }

      if (
        input.kind === 'interval' &&
        (!Number.isInteger(minutes) || minutes < 1 || minutes > 525600)
      ) {
        throw new Error('Repeat every 1–525,600 minutes.');
      }

      validateConnection(userId, input.provider, input.model, prompt, input);

      const id = input.id || randomUUID();
      const stamp = now();

      if (input.id) {
        db.prepare(
          `
          UPDATE scheduled_tasks
          SET title=?, prompt=?, provider=?, model=?, kind=?,
            minutes=?, start_at=?, next_at=?, enabled=?, updated_at=?
          WHERE id=? AND user_id=?
        `,
        ).run(
          title,
          prompt,
          input.provider,
          input.model,
          input.kind,
          minutes,
          startAt,
          startAt,
          +input.enabled,
          stamp,
          id,
          userId,
        );
      } else {
        db.prepare(
          `
          INSERT INTO scheduled_tasks
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `,
        ).run(
          id,
          userId,
          title,
          prompt,
          input.provider,
          input.model,
          input.kind,
          minutes,
          startAt,
          startAt,
          +input.enabled,
          stamp,
          stamp,
        );
      }

      return { id };
    },

    toggle(userId, input) {
      const task = owned(userId, input.id);

      if (typeof input.enabled !== 'boolean') {
        throw new Error('Choose enabled or paused.');
      }

      const next = input.enabled
        ? Math.max(task.next_at || task.start_at, now() + 1000)
        : task.next_at;

      db.prepare(
        `
        UPDATE scheduled_tasks
        SET enabled=?, next_at=?, updated_at=?
        WHERE id=?
      `,
      ).run(+input.enabled, next, now(), task.id);

      return { id: task.id };
    },

    run(userId, input) {
      return start(owned(userId, input.id), 'manual');
    },

    stop(userId, input) {
      owned(userId, input.id);

      if (active?.taskId === input.id) {
        finish(active, 'stopped', 'Stopped. Partial output retained.');
      }

      return { stopped: true };
    },

    remove(userId, input) {
      owned(userId, input.id);

      if (active?.taskId === input.id) {
        throw new Error('Stop the running task before deleting it.');
      }

      db.prepare(
        `
        DELETE FROM scheduled_tasks WHERE id=? AND user_id=?
      `,
      ).run(input.id, userId);

      return { removed: true };
    },

    history(userId, input) {
      owned(userId, input.id);

      return db
        .prepare(
          `
        SELECT id, task_id, trigger, scheduled_for,
          status, started_at, finished_at, error
        FROM scheduled_task_runs
        WHERE task_id=?
        ORDER BY rowid DESC LIMIT 50
      `,
        )
        .all(input.id);
    },

    result(userId, input) {
      session(userId);

      const row = db
        .prepare(
          `
        SELECT * FROM scheduled_task_runs
        WHERE id=? AND user_id=?
      `,
        )
        .get(input.id, userId);

      if (!row) throw new Error('Task run not found.');
      return row;
    },
  };

  return {
    actions,

    tick() {
      if (closed || active || !currentUser()) return;

      const task = db
        .prepare(
          `
        SELECT * FROM scheduled_tasks
        WHERE user_id=? AND enabled=1 AND next_at<=?
        ORDER BY next_at, created_at LIMIT 1
      `,
        )
        .get(currentUser().id, now());

      if (task) return start(task, 'schedule');
    },

    cancelAll(reason = 'Stopped because Orbit closed or you signed out.') {
      if (active) finish(active, 'interrupted', reason);
    },

    cancelProvider(userId, provider) {
      if (active?.userId === userId && active.provider === provider) {
        finish(active, 'stopped', 'Provider connection changed.');
      }
    },

    whenIdle() {
      return active?.done || Promise.resolve();
    },

    close() {
      if (closed) return;
      this.cancelAll();
      closed = true;
      db.close();
    },
  };
}

module.exports = { createTaskEngine };
