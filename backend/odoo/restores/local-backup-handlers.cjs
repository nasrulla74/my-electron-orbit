const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { transferLocalBackup } = require('./local-backup-transfer.cjs');

function registerLocalBackupUploads(
  {
    db,
    handle,
    probe,
    ownedServer,
    safeStorage,
    secureStorageAvailable,
    assertSession,
    dialog,
    getWindow,
  },
  transfer = transferLocalBackup,
) {
  const encode = (value) => Buffer.from(value).toString('base64');

  const worker = ['local-backup-inspect.py', 'standard-sql-metadata.py', 'local-backup-upload.py']
    .map((name) => {
      const content = fs
        .readFileSync(path.join(__dirname, name), 'utf8')
        .replace(/^\uFEFF/, '')
        .replace(/\r\n/g, '\n');

      return name === 'standard-sql-metadata.py' ? content.split('\nif __name__ ==')[0] : content;
    })
    .join('\n');

  const source =
    `LOCAL_UPLOAD_SOURCE="${encode(worker)}"\n` +
    worker +
    `
try:
    print(json.dumps({'success': True, 'data': local_upload_api(PAYLOAD)}))
except Exception as error:
    print(json.dumps({'success': False, 'error': str(error)}))
`;

  const ids = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

  const active = new Map();
  const busyServers = new Set();

  db.exec(`
    CREATE TABLE IF NOT EXISTS odoo_backup_imports (
      id TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id),
      server_id TEXT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
      filename TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      sha256 TEXT NOT NULL DEFAULT '',
      state TEXT NOT NULL,
      message TEXT NOT NULL DEFAULT '',
      inspection_json TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  function owned(userId, id) {
    if (typeof id !== 'string' || !ids.test(id)) {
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

  function publicRow(row) {
    return {
      id: row.id,
      serverId: row.server_id,
      fileName: row.filename,
      sizeBytes: row.size_bytes,
      sha256: row.sha256,
      state: row.state,
      message: row.message,
      createdAt: row.created_at,
      inspection: row.inspection_json ? JSON.parse(row.inspection_json) : null,
    };
  }

  function save(row, state, message, sha = row.sha256, inspection = null) {
    db.prepare(
      `
      UPDATE odoo_backup_imports
      SET state = ?, message = ?, sha256 = ?,
          inspection_json = ?, updated_at = ?
      WHERE id = ? AND user_id = ?
    `,
    ).run(
      state,
      message || '',
      sha,
      inspection ? JSON.stringify(inspection) : null,
      new Date().toISOString(),
      row.id,
      row.user_id,
    );

    return owned(row.user_id, row.id);
  }

  function credentialsFor(server) {
    secureStorageAvailable();

    try {
      return JSON.parse(safeStorage.decryptString(Buffer.from(server.credentials, 'base64')));
    } catch {
      throw new Error('Server credentials could not be decrypted.');
    }
  }

  async function remote(userId, server, credentials, payload) {
    assertSession(userId);

    const script =
      'import base64,json\n' +
      `PAYLOAD=json.loads(base64.b64decode("${encode(JSON.stringify(payload))}"))\n` +
      source;

    const result = await probe(server, credentials, server.fingerprint, script, 60000);

    assertSession(userId);

    if (!result.metrics.success) {
      throw new Error(result.metrics.error || 'Import request failed.');
    }

    return result.metrics.data;
  }

  function progress(userId, row, value) {
    assertSession(userId);
    const window = getWindow();

    if (window && !window.isDestroyed() && !window.webContents.isDestroyed()) {
      window.webContents.send('backup:upload-progress', {
        id: row.id,
        serverId: row.server_id,
        ...value,
      });
    }
  }

  function acceptStatus(row, value) {
    if (
      !value ||
      value.id !== row.id ||
      value.sizeBytes !== row.size_bytes ||
      !['uploading', 'queued', 'inspecting', 'ready', 'failed', 'metadata-needed'].includes(
        value.state,
      )
    ) {
      throw new Error('Invalid remote import status.');
    }

    if (row.sha256 && value.sha256 && row.sha256 !== value.sha256) {
      throw new Error('Import checksum identity mismatch.');
    }

    if (
      value.state === 'ready' &&
      (!row.sha256 ||
        value.sha256 !== row.sha256 ||
        !['16.0', '17.0', '18.0', '19.0', '20.0'].includes(value.inspection?.version) ||
        !['orbit', 'odoo'].includes(value.inspection?.format))
    ) {
      throw new Error('The upload has not passed checksum and format verification.');
    }

    if (
      value.state === 'metadata-needed' &&
      (!row.sha256 ||
        value.sha256 !== row.sha256 ||
        value.inspection?.format !== 'odoo-candidate' ||
        value.inspection?.requiresDatabaseInspection !== true ||
        value.inspection?.version !== null)
    ) {
      throw new Error('Unverified manifestless backup metadata.');
    }

    const interrupted = value.state === 'uploading' && !active.has(row.id);

    return save(
      row,
      interrupted ? 'interrupted' : value.state,
      interrupted
        ? 'Upload interrupted. Select the backup again; no instance was created.'
        : value.error || value.phase,
      row.sha256,
      value.inspection || null,
    );
  }

  handle('uploadLocalOdooBackup', async (userId, input) => {
    const server = ownedServer(userId, input.serverId);

    if (!server.fingerprint?.startsWith('SHA256:')) {
      throw new Error('Verify and save the server fingerprint first.');
    }

    const key = `${userId}:${server.id}`;

    if (busyServers.has(key)) {
      throw new Error('An upload is already active for this server.');
    }

    busyServers.add(key);
    let row;
    let entry;

    try {
      const selection = await dialog.showOpenDialog(getWindow(), {
        title: 'Upload Odoo backup',
        properties: ['openFile'],
        filters: [
          {
            name: 'Odoo / Orbit backup',
            extensions: ['zip', 'gz', 'tgz'],
          },
        ],
      });

      assertSession(userId);

      if (selection.canceled || !selection.filePaths?.[0]) {
        return { canceled: true };
      }

      const localFile = selection.filePaths[0];
      const info = await fsp.stat(localFile);

      if (
        !info.isFile() ||
        !Number.isSafeInteger(info.size) ||
        info.size <= 0 ||
        info.size > 20 * 1024 ** 3
      ) {
        throw new Error('Choose a regular backup file between 1 byte and 20 GiB.');
      }

      const credentials = credentialsFor(server);
      const id = randomUUID();
      const now = new Date().toISOString();

      db.prepare(
        `
        INSERT INTO odoo_backup_imports
          (id,user_id,server_id,filename,size_bytes,state,created_at,updated_at)
        VALUES (?,?,?,?,?,'uploading',?,?)
      `,
      ).run(id, userId, server.id, path.basename(localFile), info.size, now, now);

      row = owned(userId, id);
      entry = {
        controller: new AbortController(),
        userId,
        canCancel: true,
      };
      active.set(id, entry);

      progress(userId, row, {
        bytes: 0,
        total: info.size,
        phase: 'reserving',
      });

      const reserved = await remote(userId, server, credentials, {
        action: 'reserve',
        id,
        sizeBytes: info.size,
      });

      const expected = `/var/lib/orbit/backup-imports/${id}/archive.part`;

      if (reserved.id !== id || reserved.remotePath !== expected) {
        throw new Error('Invalid upload reservation.');
      }

      entry.controller.signal.throwIfAborted();

      const uploaded = await transfer({
        server,
        credentials,
        localFile,
        remotePath: expected,
        signal: entry.controller.signal,
        onProgress: (value) => progress(userId, row, value),
      });

      assertSession(userId);
      entry.controller.signal.throwIfAborted();

      if (uploaded.sizeBytes !== info.size || !/^[a-f0-9]{64}$/.test(uploaded.sha256)) {
        throw new Error('Local file size or checksum changed. Select the backup again.');
      }

      entry.canCancel = false;

      row = save(row, 'verifying', 'VPS checksum verification requested.', uploaded.sha256);

      progress(userId, row, {
        bytes: info.size,
        total: info.size,
        phase: 'verifying',
      });

      const value = await remote(userId, server, credentials, {
        action: 'commit',
        id,
        sha256: uploaded.sha256,
      });

      row = acceptStatus(row, value);
      return publicRow(row);
    } catch (error) {
      if (row) {
        save(
          row,
          'upload-unknown',
          'Upload was not confirmed. Refresh status before retrying; no instance was requested.',
        );
      }

      throw error;
    } finally {
      if (row) active.delete(row.id);
      busyServers.delete(key);
    }
  });

  handle('reinspectLocalBackupImport', async (userId, input) => {
    const row = owned(userId, input.id);
    const server = ownedServer(userId, row.server_id);
    const key = `${userId}:${server.id}`;

    if (busyServers.has(key)) {
      throw new Error('Wait for the active upload request.');
    }

    if (!['failed', 'metadata-needed'].includes(row.state) || !/^[a-f0-9]{64}$/.test(row.sha256)) {
      throw new Error(
        'Select a failed or metadata-needed import with a completed upload checksum.',
      );
    }
    busyServers.add(key);

    try {
      const value = await remote(userId, server, credentialsFor(server), {
        action: 'commit',
        id: row.id,
        sha256: row.sha256,
      });

      return publicRow(acceptStatus(row, value));
    } finally {
      busyServers.delete(key);
    }
  });

  handle('localBackupImports', (userId, input) => {
    const server = ownedServer(userId, input.serverId);

    return db
      .prepare(
        `
      SELECT * FROM odoo_backup_imports
      WHERE user_id = ? AND server_id = ?
      ORDER BY created_at DESC
      LIMIT 20
    `,
      )
      .all(userId, server.id)
      .map(publicRow);
  });

  handle('localBackupImportStatus', async (userId, input) => {
    const row = owned(userId, input.id);
    const server = ownedServer(userId, row.server_id);

    if (active.has(row.id)) return publicRow(row);

    const value = await remote(userId, server, credentialsFor(server), {
      action: 'status',
      id: row.id,
    });

    return publicRow(acceptStatus(row, value));
  });

  handle('cancelLocalBackupUpload', (userId, input) => {
    const row = owned(userId, input.id);
    const entry = active.get(row.id);

    if (!entry?.canCancel) return { canceled: false };

    entry.controller.abort(new Error('Upload canceled. No instance was requested.'));

    return { canceled: true };
  });

  return {
    disconnectAll() {
      for (const entry of active.values()) {
        entry.controller.abort(new Error('Orbit disconnected. Upload interrupted.'));
      }
    },
  };
}

module.exports = { registerLocalBackupUploads };
