const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { availableVersions } = require('../instances/odoo-runtime.cjs');
const { buildCreateScript } = require('../instances/odoo-create.cjs');

function registerLocalBackupRestores({
  db,
  handle,
  probe,
  ownedServer,
  safeStorage,
  secureStorageAvailable,
  assertSession,
}) {
  const encode = (value) => Buffer.from(value).toString('base64');

  const python = (name) =>
    fs
      .readFileSync(path.join(__dirname, name), 'utf8')
      .replace(/^\uFEFF/, '')
      .replace(/\r\n/g, '\n');

  const original = python('restore-worker.py');
  const marker = '\nif __name__ == "__main__":';
  const position = original.indexOf(marker);

  if (position < 0 || position !== original.lastIndexOf(marker)) {
    throw new Error('Restore worker entry point was not found uniquely.');
  }

  const source =
    `VERIFIER_SOURCE="${encode(fs.readFileSync(path.join(__dirname, 'restore-verify.py')))}"\n` +
    original.slice(0, position) +
    '\n' +
    python('local-backup-inspect.py') +
    '\n' +
    python('standard-sql-metadata.py').split('\nif __name__ ==')[0] +
    '\n' +
    python('standard-backup-plan.py') +
    '\n' +
    python('local-restore-archive.py') +
    '\n' +
    python('standard-source-check.py') +
    '\n' +
    original.slice(position);

  const idPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

  const starting = new Set();

  db.exec(`
    CREATE TABLE IF NOT EXISTS odoo_import_restore_jobs (
      id TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id),
      server_id TEXT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
      import_id TEXT NOT NULL REFERENCES odoo_backup_imports(id),
      target_id TEXT NOT NULL REFERENCES odoo_container_instances(id),
      created_at TEXT NOT NULL,
      restore_mode TEXT NOT NULL DEFAULT 'neutralized'
    );
  `);

  const columns = db.prepare('PRAGMA table_info(odoo_import_restore_jobs)').all();
  if (!columns.some((column) => column.name === 'restore_mode')) {
    db.exec("ALTER TABLE odoo_import_restore_jobs ADD COLUMN restore_mode TEXT NOT NULL DEFAULT 'neutralized'");
  }

  function ownedImport(userId, id) {
    if (typeof id !== 'string' || !idPattern.test(id)) {
      throw new Error('Invalid import ID.');
    }

    const row = db
      .prepare(
        `
      SELECT * FROM odoo_backup_imports
      WHERE id = ? AND user_id = ?
    `,
      )
      .get(id, userId);

    if (!row) throw new Error('Import not found.');
    return row;
  }

  async function remote(userId, row, payload) {
    const server = ownedServer(userId, row.server_id);
    secureStorageAvailable();

    let credentials;

    try {
      credentials = JSON.parse(
        safeStorage.decryptString(Buffer.from(server.credentials, 'base64')),
      );
    } catch {
      throw new Error('Server credentials could not be decrypted.');
    }

    assertSession(userId);

    const script =
      'import base64,json\n' +
      `PAYLOAD=json.loads(base64.b64decode("${encode(JSON.stringify(payload))}"))\n` +
      `WORKER_SOURCE="${encode(source)}"\n` +
      source;

    const response = await probe(
      server,
      credentials,
      server.fingerprint,
      script,
      ['info', 'check-sources'].includes(payload.action) ? 600000 : 60000,
    );

    assertSession(userId);

    if (!response.metrics.success) {
      throw new Error(response.metrics.error || 'Local restore request failed.');
    }

    return response.metrics.data;
  }

  handle('localBackupSourceInstances', (userId, input) => {
    const row = ownedImport(userId, input.id);
    ownedServer(userId, row.server_id);

    return db
      .prepare(
        `
      SELECT id, name FROM odoo_container_instances
      WHERE user_id = ?
        AND server_id = ?
        AND status = 'ready'
        AND version = '16.0'
      ORDER BY name
    `,
      )
      .all(userId, row.server_id);
  });

  handle('checkLocalBackupSources', async (userId, input) => {
    const row = ownedImport(userId, input.id);
    const inspection = JSON.parse(row.inspection_json || '{}');

    if (row.state !== 'ready' || inspection.format !== 'odoo' || inspection.version !== '16.0') {
      throw new Error('Select a verified standard Odoo 16 ZIP.');
    }

    if (typeof input.templateId !== 'string' || !idPattern.test(input.templateId)) {
      throw new Error('Choose an addon-source instance.');
    }

    const template = db
      .prepare(
        `
      SELECT id FROM odoo_container_instances
      WHERE id = ?
        AND user_id = ?
        AND server_id = ?
        AND status = 'ready'
        AND version = '16.0'
    `,
      )
      .get(input.templateId, userId, row.server_id);

    if (!template) {
      throw new Error('Choose a ready Odoo 16 source instance on this server.');
    }

    const key = `${userId}:${row.server_id}`;

    if (starting.has(key)) {
      throw new Error('An import operation is already being prepared.');
    }

    starting.add(key);

    try {
      return await remote(userId, row, {
        action: 'check-sources',
        sourceId: row.id,
        templateId: template.id,
        sha256: row.sha256,
      });
    } finally {
      starting.delete(key);
    }
  });

  handle('startLocalBackupRestore', async (userId, input) => {
    const row = ownedImport(userId, input.id);
    ownedServer(userId, row.server_id);

    if (row.state !== 'ready' || input.reviewed !== true) {
      throw new Error('Select a verified import and review the new-instance restore.');
    }

    const inspection = JSON.parse(row.inspection_json || '{}');

    const { version, imageDigest } = inspection;

    if (
      inspection.format !== 'orbit' ||
      !availableVersions.includes(version)
    ) {
      throw new Error('Select a verified Orbit backup from Odoo 16.0 through 20.0.');
    }

    const restoreMode = input.restoreMode === undefined ? 'neutralized' : input.restoreMode;
    if (!['neutralized', 'production'].includes(restoreMode)) {
      throw new Error('Choose a valid restore mode.');
    }

    const name = String(input.name || '').trim();
    const login = String(input.adminLogin || '').trim();

    if (!/^[a-z][a-z0-9-]{2,39}$/.test(name)) {
      throw new Error('Use a new name of 3–40 lowercase letters, numbers, or hyphens.');
    }

    if (!login || login.length > 150 || /[\r\n]/.test(login)) {
      throw new Error('Enter a valid administrator login.');
    }

    if (
      typeof input.adminPassword !== 'string' ||
      input.adminPassword.length < 12 ||
      input.adminPassword.length > 200
    ) {
      throw new Error('Use an administrator password of 12–200 characters.');
    }

    if (
      typeof input.masterPassword !== 'string' ||
      !/^[A-Za-z0-9!@$^*_=+.-]{12,200}$/.test(input.masterPassword)
    ) {
      throw new Error('Master password: 12–200 letters, numbers, or ! @ $ ^ * _ = + . -');
    }

    const key = `${userId}:${row.server_id}`;

    if (starting.has(key)) {
      throw new Error('A restore request is already being prepared.');
    }

    starting.add(key);
    let targetId;

    try {
      const duplicate = () =>
        db
          .prepare(
            `
        SELECT id FROM odoo_container_instances
        WHERE server_id = ? AND name = ?
      `,
          )
          .get(row.server_id, name);

      if (duplicate()) {
        throw new Error('That instance name already exists. Choose a new name.');
      }

      const pending = db
        .prepare(
          `
        SELECT j.id
        FROM odoo_import_restore_jobs j
        JOIN odoo_container_instances i ON i.id = j.target_id
        WHERE j.server_id = ?
          AND i.status IN ('restoring','restore-unknown')
        LIMIT 1
      `,
        )
        .get(row.server_id);

      if (pending) {
        throw new Error(
          'Refresh and finish the previous imported restore before starting another.',
        );
      }

      const information = await remote(userId, row, {
        action: 'info',
        sourceId: row.id,
        backupId: row.id,
        archiveSource: 'upload',
      });

      if (
        information.version !== version ||
        information.digest !== imageDigest ||
        information.sha256 !== row.sha256 ||
        !/^(?:docker.io\/library\/)?odoo@sha256:[a-f0-9]{64}$/.test(information.digest || '')
      ) {
        throw new Error('Uploaded archive metadata or checksum changed. Inspect the import again.');
      }

      if (duplicate()) {
        throw new Error('That instance name already exists. Choose a new name.');
      }

      targetId = randomUUID();

      while (targetId.replace(/-/g, '').slice(0, 16) === row.id.replace(/-/g, '').slice(0, 16)) {
        targetId = randomUUID();
      }

      const provision = buildCreateScript({
        id: targetId,
        name,
        version,
        digest: information.digest,
        postgresDigest: information.postgresDigest,
        adminLogin: login,
        adminPassword: input.adminPassword,
        masterPassword: input.masterPassword,
      });

      const now = new Date().toISOString();
      db.exec('BEGIN');

      try {
        db.prepare(
          `
          INSERT INTO odoo_container_instances
            (id,user_id,server_id,name,version,image_digest,
             status,created_at,updated_at)
          VALUES (?,?,?,?,?,?,'restoring',?,?)
        `,
        ).run(targetId, userId, row.server_id, name, version, information.digest, now, now);

        db.prepare(
          `
          INSERT INTO odoo_import_restore_jobs
            (id,user_id,server_id,import_id,target_id,created_at,restore_mode)
          VALUES (?,?,?,?,?,?,?)
        `,
        ).run(targetId, userId, row.server_id, row.id, targetId, now, restoreMode);

        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        targetId = undefined;
        throw error;
      }

      try {
        return await remote(userId, row, {
          action: 'start',
          sourceId: row.id,
          targetId,
          backupId: row.id,
          archiveSource: 'upload',
          sha256: information.sha256,
          name,
          adminLogin: login,
          adminPassword: input.adminPassword,
          provisionScript: encode(provision),
          restoreMode,
        });
      } catch (error) {
        db.prepare(
          `
          UPDATE odoo_container_instances
          SET status='restore-unknown', message=?
          WHERE id=? AND user_id=?
        `,
        ).run(
          'Restore start was not confirmed. Refresh imported restore history before retrying.',
          targetId,
          userId,
        );

        throw error;
      }
    } finally {
      starting.delete(key);
    }
  });

  handle('localBackupRestores', async (userId, input) => {
    const row = ownedImport(userId, input.id);
    ownedServer(userId, row.server_id);

    const jobs = db
      .prepare(
        `
      SELECT * FROM odoo_import_restore_jobs
      WHERE import_id=? AND user_id=?
      ORDER BY created_at DESC
      LIMIT 20
    `,
      )
      .all(row.id, userId);

    if (!jobs.length) return [];

    const targets = new Map(jobs.map((job) => [job.target_id, job.restore_mode]));

    const reported = await remote(userId, row, {
      action: 'list',
      sourceId: row.id,
      targets: [...targets.keys()],
    });

    const result = [];

    for (const value of reported) {
      const restoreMode = targets.get(value.targetId);
      if (!restoreMode) continue;
      const neutralized = restoreMode === 'neutralized';

      const target = db
        .prepare(
          `
        SELECT * FROM odoo_container_instances
        WHERE id=? AND user_id=?
      `,
        )
        .get(value.targetId, userId);

      if (!target) continue;

      if (!['deleted', 'deleting', 'deletion-unknown'].includes(target.status)) {
        const state =
          value.state === 'completed'
            ? 'ready'
            : value.state === 'failed'
              ? 'restore-failed'
              : 'restoring';

        const metadata = value.state === 'completed' ? value.metadata : null;

        if (
          metadata &&
          (metadata.id !== target.id ||
            metadata.version !== target.version ||
            (metadata.restoreMode ?? 'neutralized') !== restoreMode ||
            metadata.neutralized !== neutralized ||
            metadata.isolatedRestore !== neutralized)
        ) {
          throw new Error('Restored target identity or restore mode verification failed.');
        }

        if (value.state === 'completed' && !metadata) {
          throw new Error('Completed restore metadata is missing.');
        }

        db.prepare(
          `
          UPDATE odoo_container_instances
          SET status=?,
              metadata_json=COALESCE(?,metadata_json),
              message=?, updated_at=?
          WHERE id=? AND user_id=?
        `,
        ).run(
          state,
          metadata ? JSON.stringify(metadata) : null,
          value.error || value.phase || '',
          new Date().toISOString(),
          target.id,
          userId,
        );
      }

      result.push({ ...value, restoreMode });
    }

    for (const job of jobs) {
      if (!result.some((value) => value.targetId === job.target_id)) {
        const target = db
          .prepare(
            `
          SELECT name FROM odoo_container_instances
          WHERE id=? AND user_id=?
        `,
          )
          .get(job.target_id, userId);

        result.push({
          targetId: job.target_id,
          name: target?.name || job.target_id,
          state: 'unknown',
          restoreMode: job.restore_mode,
          phase: 'Remote restore status is unavailable. Inspect before retrying.',
          error: '',
        });
      }
    }

    return result;
  });
}

module.exports = { registerLocalBackupRestores };
