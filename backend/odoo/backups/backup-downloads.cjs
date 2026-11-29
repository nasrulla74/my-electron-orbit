const fs = require('node:fs');
const fsp = require('node:fs/promises');
const { createHash, randomUUID } = require('node:crypto');
const { Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { Client } = require('ssh2');
const { zipBackup } = require('./backup-zip.cjs');

function registerBackupDownloads({
  db,
  handle,
  probe,
  ownedServer,
  safeStorage,
  secureStorageAvailable,
  assertSession,
  dialog,
  getWindow,
}) {
  const downloads = new Set();
  const inProgress = new Set();

  const uuidPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

  function canceled(signal) {
    if (signal.aborted) {
      throw signal.reason || new Error('Download canceled.');
    }
  }

  function connect(entry, server, credentials) {
    return new Promise((resolve, reject) => {
      const { client, controller } = entry;
      const signal = controller.signal;
      let mismatch = false;

      const timer = setTimeout(() => {
        finish(new Error('SSH connection timed out.'));
      }, 20000);

      function finish(error) {
        clearTimeout(timer);

        client.removeListener('ready', ready);
        client.removeListener('error', failed);
        client.removeListener('close', closed);

        signal.removeEventListener('abort', aborted);

        if (error) reject(error);
        else resolve();
      }

      function ready() {
        finish();
      }

      function failed(error) {
        finish(
          mismatch
            ? new Error(
                'SSH fingerprint changed. Verify the ' + 'server identity before downloading.',
              )
            : error,
        );
      }

      function closed() {
        finish(new Error('SSH connection closed.'));
      }

      function aborted() {
        finish(signal.reason || new Error('Download canceled.'));
      }

      client.once('ready', ready);
      client.once('error', failed);
      client.once('close', closed);

      signal.addEventListener('abort', aborted, { once: true });

      if (signal.aborted) {
        aborted();
        return;
      }

      try {
        client.connect({
          host: server.host,
          port: server.port,
          username: server.username,
          ...credentials,
          readyTimeout: 15000,
          keepaliveInterval: 15000,
          keepaliveCountMax: 3,
          hostHash: 'sha256',

          hostVerifier: (hex) => {
            const fingerprint =
              'SHA256:' + Buffer.from(hex, 'hex').toString('base64').replace(/=+$/, '');

            mismatch = fingerprint !== server.fingerprint;

            return !mismatch;
          },
        });
      } catch (error) {
        finish(error);
      }
    });
  }

  function openSftp(entry) {
    return new Promise((resolve, reject) => {
      const signal = entry.controller.signal;

      function abort() {
        reject(signal.reason || new Error('Download canceled.'));
      }

      signal.addEventListener('abort', abort, { once: true });

      if (signal.aborted) {
        abort();
        return;
      }

      try {
        entry.client.sftp((error, channel) => {
          signal.removeEventListener('abort', abort);

          if (signal.aborted) {
            channel?.end();
            abort();
            return;
          }

          if (error) reject(error);
          else resolve(channel);
        });
      } catch (error) {
        signal.removeEventListener('abort', abort);
        reject(error);
      }
    });
  }

  handle('downloadInstanceBackup', async (userId, input) => {
    if (typeof input.backupId !== 'string' || !uuidPattern.test(input.backupId)) {
      throw new Error('Invalid backup ID.');
    }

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

    if (!uuidPattern.test(row.id)) {
      throw new Error('Invalid instance ID.');
    }

    const key = `${userId}:${row.id}:${input.backupId}`;

    if (inProgress.has(key)) {
      throw new Error('This backup is already being downloaded.');
    }

    inProgress.add(key);

    let temporary = '';
    let zipTemporary = '';
    let entry;

    try {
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

      const encoded = Buffer.from(
        JSON.stringify({
          id: row.id,
          backupId: input.backupId,
        }),
      ).toString('base64');

      const script = `
import base64, json, re, stat
from pathlib import Path

p = json.loads(
    base64.b64decode("${encoded}").decode("utf-8")
)

try:
    job = (
        Path('/opt/orbit/instances')
        / p['id']
        / 'backup-jobs'
        / p['backupId']
        / 'status.json'
    )

    data = json.loads(job.read_text())

    if (
        data.get('state') != 'completed'
        or data.get('instanceId') != p['id']
        or data.get('id') != p['backupId']
    ):
        raise RuntimeError(
            'Select a completed backup belonging to this instance.'
        )

    archive = (
        Path('/var/backups/orbit')
        / p['id']
        / (p['backupId'] + '.tar.gz')
    )

    info = archive.lstat()

    if not stat.S_ISREG(info.st_mode):
        raise RuntimeError(
            'The backup archive is not a regular file.'
        )

    if (
        info.st_size != data.get('sizeBytes')
        or not re.fullmatch(
            r'[a-f0-9]{64}',
            data.get('sha256', '')
        )
    ):
        raise RuntimeError(
            'Backup metadata or archive size does not match.'
        )

    print(json.dumps({
        'success': True,
        'sizeBytes': info.st_size,
        'sha256': data['sha256']
    }))

except Exception as error:
    print(json.dumps({
        'success': False,
        'error': str(error)
    }))
`;

      const response = await probe(server, credentials, server.fingerprint, script, 60000);

      const metadata = response.metrics;

      if (!metadata.success) {
        throw new Error(metadata.error || 'Backup lookup failed.');
      }

      if (
        !Number.isSafeInteger(metadata.sizeBytes) ||
        metadata.sizeBytes <= 0 ||
        !/^[a-f0-9]{64}$/.test(metadata.sha256)
      ) {
        throw new Error('Invalid backup metadata.');
      }

      assertSession(userId);

      const selection = await dialog.showSaveDialog(getWindow(), {
        title: 'Save verified Odoo backup',
        defaultPath: `${row.name}-${input.backupId.slice(0, 8)}.zip`,

        filters: [
          {
            name: 'Orbit ZIP backup',
            extensions: ['zip'],
          },
          {
            name: 'Original Orbit archive',
            extensions: ['gz'],
          },
        ],

        properties: ['showOverwriteConfirmation', 'createDirectory'],
      });

      if (selection.canceled || !selection.filePath) {
        return { canceled: true };
      }

      const isZip = selection.filePath.toLowerCase().endsWith('.zip');

      if (!isZip && !selection.filePath.toLowerCase().endsWith('.gz')) {
        throw new Error('Save the backup as .zip or .tar.gz.');
      }

      assertSession(userId);

      entry = {
        client: new Client(),
        controller: new AbortController(),
      };

      downloads.add(entry);

      entry.client.on('error', () => {});

      await connect(entry, server, credentials);

      entry.client.on('error', (error) => {
        entry.controller.abort(error);
      });

      entry.client.on('close', () => {
        entry.controller.abort(new Error('SSH connection closed.'));
      });

      canceled(entry.controller.signal);

      const sftp = await openSftp(entry);

      const remote = `/var/backups/orbit/${row.id}/` + `${input.backupId}.tar.gz`;

      temporary = `${selection.filePath}.orbit-` + `${randomUUID()}.part`;

      const hash = createHash('sha256');

      let bytes = 0;
      let lastProgress = 0;

      function progress(force = false, phase = 'downloading') {
        if (!force && Date.now() - lastProgress < 250) {
          return;
        }

        assertSession(userId);
        lastProgress = Date.now();

        const window = getWindow();

        if (window && !window.isDestroyed()) {
          window.webContents.send('backup:download-progress', {
            instanceId: row.id,
            backupId: input.backupId,
            bytes,
            total: metadata.sizeBytes,
            phase,
          });
        }
      }

      const verify = new Transform({
        transform(chunk, encoding, callback) {
          try {
            canceled(entry.controller.signal);

            bytes += chunk.length;

            if (bytes > metadata.sizeBytes) {
              throw new Error('Remote archive size changed during download.');
            }

            hash.update(chunk);
            progress();
            callback(null, chunk);
          } catch (error) {
            callback(error);
          }
        },
      });

      await pipeline(
        sftp.createReadStream(remote),
        verify,

        fs.createWriteStream(temporary, {
          flags: 'wx',
          mode: 0o600,
        }),

        { signal: entry.controller.signal },
      );

      const checksum = hash.digest('hex');

      if (bytes !== metadata.sizeBytes || checksum !== metadata.sha256) {
        throw new Error('Checksum or size mismatch. ' + 'The unverified download was discarded.');
      }

      assertSession(userId);
      canceled(entry.controller.signal);
      progress(true);

      let saved = {
        format: 'tar.gz',
        sizeBytes: bytes,
        sha256: checksum,
      };

      if (isZip) {
        zipTemporary = `${selection.filePath}.orbit-${randomUUID()}.part`;

        progress(true, 'packaging');

        const zip = await zipBackup(temporary, zipTemporary, {
          signal: entry.controller.signal,
          metadata: {
            instanceId: row.id,
            backupId: input.backupId,
            sourceArchiveSha256: checksum,
          },
          onProgress: () => {
            assertSession(userId);
            canceled(entry.controller.signal);
            progress(false, 'packaging');
          },
        });

        assertSession(userId);
        canceled(entry.controller.signal);

        await fsp.rename(zipTemporary, selection.filePath);
        zipTemporary = '';

        saved = {
          format: 'zip',
          ...zip,
        };
      } else {
        await fsp.rename(temporary, selection.filePath);
        temporary = '';
      }

      return {
        canceled: false,
        verified: true,
        path: selection.filePath,
        sourceSha256: checksum,
        ...saved,
      };
    } finally {
      if (entry) {
        downloads.delete(entry);

        entry.controller.abort(new Error('Download finished or canceled.'));

        entry.client.destroy();
      }

      if (temporary) {
        await fsp.unlink(temporary).catch(() => {});
      }

      if (zipTemporary) {
        await fsp.unlink(zipTemporary).catch(() => {});
      }

      inProgress.delete(key);
    }
  });

  return {
    disconnectAll() {
      for (const entry of downloads) {
        entry.controller.abort(new Error('Download canceled because the session closed.'));

        entry.client.destroy();
      }
    },
  };
}

module.exports = { registerBackupDownloads };
