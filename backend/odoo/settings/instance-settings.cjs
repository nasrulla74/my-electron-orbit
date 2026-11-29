const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

function registerInstanceSettings({
  db,
  handle,
  probe,
  ownedServer,
  safeStorage,
  secureStorageAvailable,
  assertSession,
}) {
  const readPython = (name) =>
    fs
      .readFileSync(path.join(__dirname, name), 'utf8')
      .replace(/^\uFEFF/, '')
      .replace(/\r\n/g, '\n');

  const workerSource = ['../performance/performance-route.py', '../performance/performance-apply-core.py', '../performance/performance-apply.py']
    .map(readPython)
    .join('\n');

  const source =
    `PERFORMANCE_APPLY_SOURCE="${Buffer.from(workerSource).toString('base64')}"\n` +
    workerSource +
    '\n' +
    ['../performance/performance-jobs.py', '../performance/odoo-performance.py', './odoo-settings.py'].map(readPython).join('\n');

  const active = new Set();

  async function operate(userId, input, action) {
    const row = db
      .prepare(
        `
      SELECT *
      FROM odoo_container_instances
      WHERE id = ? AND user_id = ?
    `,
      )
      .get(input.id, userId);

    if (!row) {
      throw new Error('Instance not found.');
    }

    if (['deleted', 'deleting', 'deletion-unknown'].includes(row.status)) {
      throw new Error('Instance settings are unavailable after deletion.');
    }

    const server = ownedServer(userId, row.server_id);

    secureStorageAvailable();

    const payload = { id: row.id, action };

    if (['performanceApply', 'performanceRecover'].includes(action)) {
      if (input.reviewed !== true) {
        throw new Error('Review the downtime before applying.');
      }

      payload.reviewed = true;
    }

    if (['performance', 'performanceApply'].includes(action)) {
      if (
        row.status !== 'ready' ||
        !Number.isInteger(input.workers) ||
        input.workers < 0 ||
        input.workers > 8 ||
        typeof input.revision !== 'string'
      ) {
        throw new Error('Open a ready instance and choose 0–8 workers.');
      }

      payload.workers = input.workers;
      payload.revision = input.revision;
    }

    if (action === 'performanceRecover') {
      if (typeof input.jobId !== 'string' || !/^[a-f0-9-]{36}$/.test(input.jobId)) {
        throw new Error('Invalid performance job ID.');
      }

      payload.jobId = input.jobId;
    }

    if (action === 'save') {
      if (typeof input.content !== 'string' || input.content.length > 131072) {
        throw new Error('Configuration must be under 128 KB.');
      }

      payload.content = input.content;
      payload.revision = input.revision;

      if (['performanceApply', 'performanceRecover'].includes(action)) {
        if (input.reviewed !== true) {
          throw new Error('Review the downtime before applying.');
        }

        payload.reviewed = true;
      }

      if (action === 'performanceRecover') {
        if (typeof input.jobId !== 'string' || !/^[a-f0-9-]{36}$/.test(input.jobId)) {
          throw new Error('Invalid performance job ID.');
        }

        payload.jobId = input.jobId;
      }
    }

    if (action === 'master') {
      if (
        typeof input.password !== 'string' ||
        input.password.length < 12 ||
        input.password.length > 200
      ) {
        throw new Error('Use a master password of 12–200 characters.');
      }

      payload.password = input.password;
      payload.revision = input.revision;
    }

    if (action === 'clone') {
      for (const key of ['name', 'url', 'branch', 'commit', 'username', 'token']) {
        const value = input[key] ?? '';

        if (typeof value !== 'string' || value.length > 4096) {
          throw new Error('Invalid repository details.');
        }

        payload[key] = value;
      }

      if (!payload.username) {
        payload.username = 'x-access-token';
      }
    }

    let credentials;

    try {
      credentials = JSON.parse(
        safeStorage.decryptString(Buffer.from(server.credentials, 'base64')),
      );
    } catch {
      throw new Error('Server credentials could not be decrypted.');
    }

    const key = `${server.host}:${server.port}:${row.id}`;

    const mutating = !['get', 'performanceStatus'].includes(action);

    if (mutating && active.has(key)) {
      throw new Error('An instance settings operation is running.');
    }

    if (mutating) active.add(key);

    const operationId = randomUUID();

    try {
      if (mutating) {
        const labels = {
          clone: 'clone addons',
          save: 'save config',
          master: 'reset master password',
          performance: 'save performance',
          performanceApply: 'start performance apply',
          performanceRecover: 'start performance recovery',
        };

        db.prepare(
          `
          INSERT INTO odoo_container_operations (
            id, user_id, instance_id,
            action, status, created_at
          )
          VALUES (?, ?, ?, ?, 'running', ?)
        `,
        ).run(operationId, userId, row.id, labels[action], new Date().toISOString());
      }

      const encoded = Buffer.from(JSON.stringify(payload)).toString('base64');

      const script =
        'import base64, json\n' +
        `PAYLOAD = json.loads(base64.b64decode("${encoded}").decode("utf-8"))\n` +
        source;

      const response = await probe(
        server,
        credentials,
        server.fingerprint,
        script,
        action === 'clone' ? 600000 : 120000,
      );

      const result = response.metrics;

      if (!result.success) {
        throw new Error(result.error || 'Settings operation failed.');
      }

      assertSession(userId);

      if (mutating) {
        db.prepare(
          `
          UPDATE odoo_container_operations
          SET status = 'completed',
              message = ?,
              completed_at = ?
          WHERE id = ?
        `,
        ).run(result.settings.message, new Date().toISOString(), operationId);
      }

      return result.settings;
    } catch (error) {
      if (mutating) {
        db.prepare(
          `
          UPDATE odoo_container_operations
          SET status = 'unconfirmed',
              message = ?,
              completed_at = ?
          WHERE id = ? AND status = 'running'
        `,
        ).run(
          'Operation did not return success. Reload settings before retrying.',
          new Date().toISOString(),
          operationId,
        );
      }

      throw error;
    } finally {
      if (mutating) active.delete(key);
    }
  }

  handle('instancePerformanceJobs', (userId, input) => operate(userId, input, 'performanceStatus'));

  handle('applyInstancePerformance', (userId, input) => operate(userId, input, 'performanceApply'));

  handle('recoverInstancePerformance', (userId, input) =>
    operate(userId, input, 'performanceRecover'),
  );

  handle('saveInstancePerformance', (userId, input) => operate(userId, input, 'performance'));

  handle('instanceSettings', (userId, input) => operate(userId, input, 'get'));

  handle('cloneInstanceAddons', (userId, input) => operate(userId, input, 'clone'));

  handle('saveInstanceConfig', (userId, input) => operate(userId, input, 'save'));

  handle('resetInstanceMaster', (userId, input) => operate(userId, input, 'master'));
}

module.exports = { registerInstanceSettings };
