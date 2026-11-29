const fs = require('node:fs/promises');
const { createHash } = require('node:crypto');
const { Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { Client } = require('ssh2');

async function transferLocalBackup({
  server, credentials, localFile, remotePath, signal,
  onProgress = () => {}
}, ClientClass = Client) {
  const allowedPath =
    /^\/var\/lib\/orbit\/backup-imports\/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\/archive\.part$/;

  if (!allowedPath.test(remotePath)) {
    throw new Error('Invalid reserved upload path.');
  }

  if (
    !server.fingerprint ||
    !server.fingerprint.startsWith('SHA256:')
  ) {
    throw new Error(
      'Verify and save the server fingerprint first.'
    );
  }

  const controller = new AbortController();

  const abort = () => controller.abort(
    signal?.reason || new Error('Upload canceled.')
  );

  if (signal?.aborted) abort();
  signal?.addEventListener('abort', abort, { once: true });

  const client = new ClientClass();
  const stop = () => client.destroy();

  controller.signal.addEventListener(
    'abort', stop, { once: true }
  );

  let connected = false;

  client.on('error', error => {
    if (connected) controller.abort(error);
  });

  client.on('close', () => controller.abort(
    new Error('Upload SSH connection closed.')
  ));

  let file;
  let sftp;
  let success = false;

  try {
    controller.signal.throwIfAborted();

    file = await fs.open(localFile, 'r');
    const before = await file.stat({ bigint: true });

    if (
      !before.isFile() ||
      before.size <= 0n ||
      before.size > 20n * 1024n ** 3n
    ) {
      throw new Error(
        'Choose a regular backup file between 1 byte and 20 GiB.'
      );
    }

    const total = Number(before.size);

    await new Promise((resolve, reject) => {
      let mismatch = false;

      const timer = setTimeout(
        () => finish(new Error('Upload SSH connection timed out.')),
        20000
      );

      const ready = () => finish();

      const failed = error => finish(
        mismatch
          ? new Error(
              'SSH fingerprint changed. Verify the server identity before uploading.'
            )
          : error
      );

      const closed = () => finish(
        new Error('Upload SSH connection closed.')
      );

      const aborted = () => finish(controller.signal.reason);

      function finish(error) {
        clearTimeout(timer);
        client.removeListener('ready', ready);
        client.removeListener('error', failed);
        client.removeListener('close', closed);
        controller.signal.removeEventListener('abort', aborted);

        if (error) reject(error);
        else resolve();
      }

      client.once('ready', ready);
      client.once('error', failed);
      client.once('close', closed);

      controller.signal.addEventListener(
        'abort', aborted, { once: true }
      );

      if (controller.signal.aborted) return aborted();

      try {
        client.connect({
          ...credentials,
          host: server.host,
          port: server.port,
          username: server.username,
          readyTimeout: 15000,
          keepaliveInterval: 15000,
          keepaliveCountMax: 3,
          hostHash: 'sha256',

          hostVerifier: hex => {
            const actual =
              'SHA256:' +
              Buffer.from(hex, 'hex')
                .toString('base64')
                .replace(/=+$/, '');

            mismatch = actual !== server.fingerprint;
            return !mismatch;
          }
        });
      } catch (error) {
        finish(error);
      }
    });

    connected = true;

    sftp = await new Promise((resolve, reject) => {
      const aborted = () => reject(controller.signal.reason);

      controller.signal.addEventListener(
        'abort', aborted, { once: true }
      );

      if (controller.signal.aborted) {
        aborted();
        return;
      }

      client.sftp((error, channel) => {
        controller.signal.removeEventListener('abort', aborted);

        if (controller.signal.aborted) {
          channel?.end();
          reject(controller.signal.reason);
        } else if (error) {
          reject(error);
        } else {
          resolve(channel);
        }
      });
    });

    const remoteStat = () => new Promise((resolve, reject) => {
      const aborted = () => done(controller.signal.reason);

      const timer = setTimeout(
        () => done(new Error('Remote file inspection timed out.')),
        20000
      );

      function done(error, value) {
        clearTimeout(timer);
        controller.signal.removeEventListener('abort', aborted);

        if (error) reject(error);
        else resolve(value);
      }

      controller.signal.addEventListener(
        'abort', aborted, { once: true }
      );

      if (controller.signal.aborted) return aborted();

      try {
        sftp.lstat(remotePath, done);
      } catch (error) {
        done(error);
      }
    });

    const reserved = await remoteStat();

    if (
      (reserved.mode & 0o170000) !== 0o100000 ||
      reserved.size !== 0
    ) {
      throw new Error(
        'The reserved remote upload file is not empty or is not a regular file.'
      );
    }

    const hash = createHash('sha256');
    let bytes = 0;
    let last = 0;

    onProgress({ bytes: 0, total, phase: 'uploading' });

    const counter = new Transform({
      transform(chunk, encoding, callback) {
        try {
          bytes += chunk.length;

          if (bytes > total) {
            throw new Error(
              'The local backup grew during upload.'
            );
          }

          hash.update(chunk);

          if (Date.now() - last >= 150) {
            last = Date.now();
            onProgress({ bytes, total, phase: 'uploading' });
          }

          callback(null, chunk);
        } catch (error) {
          callback(error);
        }
      }
    });

    await pipeline(
      file.createReadStream({
        start: 0,
        autoClose: false
      }),
      counter,
      sftp.createWriteStream(remotePath, {
        flags: 'r+',
        start: 0,
        mode: 0o600
      }),
      { signal: controller.signal }
    );

    const after = await file.stat({ bigint: true });

    for (const key of [
      'dev', 'ino', 'size', 'mtimeNs', 'ctimeNs'
    ]) {
      if (before[key] !== after[key]) {
        throw new Error(
          'The local backup changed during upload. Select it again.'
        );
      }
    }

    const received = await remoteStat();

    if (
      bytes !== total ||
      received.size !== total ||
      (received.mode & 0o170000) !== 0o100000
    ) {
      throw new Error(
        'Uploaded byte count or remote file size does not match.'
      );
    }

    controller.signal.throwIfAborted();
    onProgress({ bytes, total, phase: 'uploaded' });

    success = true;

    return {
      sizeBytes: total,
      sha256: hash.digest('hex')
    };
  } finally {
    signal?.removeEventListener('abort', abort);
    controller.signal.removeEventListener('abort', stop);

    sftp?.end();

    if (success) client.end();
    else client.destroy();

    await file?.close();
  }
}

module.exports = { transferLocalBackup };
