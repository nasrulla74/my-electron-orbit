const fs = require('node:fs');
const fsp = require('node:fs/promises');
const { createHash } = require('node:crypto');
const { Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { createGunzip } = require('node:zlib');
const tar = require('tar-stream');
const { ZipFile } = require('yazl');

async function zipBackup(source, target, { signal, metadata, onProgress = () => {} }) {
  const zip = new ZipFile();
  const extract = tar.extract();
  const hash = createHash('sha256');
  const sourceHash = createHash('sha256');
  const names = new Set(['orbit-download.json']);
  let failed = false;

  function fail(error) {
    if (failed) return;
    failed = true;
    extract.destroy(error);
    zip.outputStream.destroy(error);
  }

  zip.on('error', fail);

  extract.on('entry', (header, stream, next) => {
    stream.once('error', fail);
    stream.once('end', next);

    try {
      onProgress();

      let name = header.name.replace(/^(?:\.\/)+/, '');
      if (header.type === 'directory') {
        name = name.replace(/\/$/, '');
      }

      if ((!name || name === '.') && header.type === 'directory') {
        stream.resume();
        return;
      }

      const parts = name.split('/');
      if (
        parts.some(
          (part) =>
            !part ||
            part === '.' ||
            part === '..' ||
            /[\\<>:"|?*\x00-\x1f]/.test(part) ||
            /[. ]$/.test(part) ||
            /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i.test(part),
        )
      ) {
        throw new Error('Backup contains a path Windows cannot extract safely: ' + name);
      }

      if (names.has(name.toLowerCase())) {
        throw new Error('Duplicate/case-conflicting ZIP entry: ' + name);
      }
      names.add(name.toLowerCase());

      if (header.type === 'directory') {
        zip.addEmptyDirectory(name, { mode: 0o40755 });
        stream.resume();
      } else if (header.type === 'file' && Number.isSafeInteger(header.size) && header.size >= 0) {
        zip.addReadStream(stream, name, {
          size: header.size,
          mode: 0o100000 | (header.mode & 0o777),
          mtime: header.mtime,
          compress: true,
        });
      } else {
        throw new Error('Unsupported ZIP backup entry: ' + name);
      }
    } catch (error) {
      stream.destroy(error);
      fail(error);
    }
  });

  const checksum = new Transform({
    transform(chunk, encoding, callback) {
      hash.update(chunk);
      callback(null, chunk);
    },
  });

  const writing = pipeline(
    zip.outputStream,
    checksum,
    fs.createWriteStream(target, { flags: 'wx', mode: 0o600 }),
    { signal },
  );
  writing.catch(fail);

  try {
    const verifySource = new Transform({
      transform(chunk, encoding, callback) {
        sourceHash.update(chunk);
        callback(null, chunk);
      },
    });

    await pipeline(fs.createReadStream(source), verifySource, createGunzip(), extract, { signal });

    if (sourceHash.digest('hex') !== metadata.sourceArchiveSha256) {
      throw new Error('Source backup changed before ZIP conversion.');
    }

    zip.addBuffer(
      Buffer.from(
        JSON.stringify(
          {
            format: 'orbit-download-zip-v1',
            ...metadata,
            note:
              'Orbit backup contents. Existing Orbit restores use ' +
              'the original archive on the VPS.',
          },
          null,
          2,
        ),
      ),
      'ORBIT-DOWNLOAD.json',
    );

    zip.end();
    await writing;

    const expected = hash.digest('hex');
    const verify = createHash('sha256');

    for await (const chunk of fs.createReadStream(target, { signal })) {
      verify.update(chunk);
    }

    if (verify.digest('hex') !== expected) {
      throw new Error('ZIP read-back verification failed.');
    }

    return {
      sha256: expected,
      sizeBytes: (await fsp.stat(target)).size,
    };
  } catch (error) {
    fail(error);
    await writing.catch(() => {});
    throw error;
  }
}

module.exports = { zipBackup };
