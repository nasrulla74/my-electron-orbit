const fs = require('node:fs');
const path = require('node:path');

const { randomUUID, createHash } = require('node:crypto');

const MAX_FILE_SIZE = 20 * 1024 * 1024;

const allowedTypes = {
  '.pdf': 'application/pdf',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
};

function detectMimeType(buffer) {
  if (buffer.subarray(0, 5).toString() === '%PDF-') {
    return 'application/pdf';
  }

  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }

  const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

  if (buffer.subarray(0, 8).equals(pngSignature)) {
    return 'image/png';
  }

  throw new Error('Unsupported file format.');
}

function createDocumentStorage(rootDirectory) {
  const root = path.resolve(rootDirectory);

  fs.mkdirSync(root, { recursive: true });

  function resolveStoredFile(filename) {
    if (typeof filename !== 'string' || !/^[a-f0-9-]{36}\.(pdf|jpg|jpeg|png)$/.test(filename)) {
      throw new Error('Invalid stored filename.');
    }

    return path.join(root, filename);
  }

  function prepare(sourcePath) {
    const originalFilename = path.basename(sourcePath);
    const extension = path.extname(originalFilename).toLowerCase();

    const expectedMime = allowedTypes[extension];

    if (!expectedMime) {
      throw new Error('Only PDF, JPG and PNG files are supported.');
    }

    const fd = fs.openSync(sourcePath, 'r');

    let buffer;

    try {
      const stat = fs.fstatSync(fd);

      if (!stat.isFile()) {
        throw new Error('Select a valid file.');
      }

      if (stat.size < 1 || stat.size > MAX_FILE_SIZE) {
        throw new Error('File must be between 1 byte and 20 MB.');
      }

      buffer = Buffer.alloc(stat.size + 1);

      let total = 0;

      while (total < buffer.length) {
        const count = fs.readSync(fd, buffer, total, buffer.length - total, null);

        if (!count) break;

        total += count;
      }

      if (total !== stat.size) {
        throw new Error('File changed while being read.');
      }

      buffer = buffer.subarray(0, total);
    } finally {
      fs.closeSync(fd);
    }

    const mimeType = detectMimeType(buffer);

    if (mimeType !== expectedMime) {
      throw new Error('File content does not match its extension.');
    }

    return {
      buffer,
      original_filename: originalFilename,
      stored_filename: `${randomUUID()}${extension}`,
      mime_type: mimeType,
      file_size: buffer.length,
      checksum_sha256: createHash('sha256').update(buffer).digest('hex'),
    };
  }

  function store(file) {
    const destination = resolveStoredFile(file.stored_filename);

    fs.writeFileSync(destination, file.buffer, {
      flag: 'wx',
      mode: 0o600,
    });

    return destination;
  }

  function remove(filename) {
    fs.rmSync(resolveStoredFile(filename), {
      force: true,
    });
  }

  function read(filename, expectedChecksum) {
    const filePath = resolveStoredFile(filename);
    const stat = fs.statSync(filePath);

    if (!stat.isFile() || stat.size > MAX_FILE_SIZE) {
      throw new Error('Invalid stored document.');
    }

    const buffer = fs.readFileSync(filePath);

    const checksum = createHash('sha256').update(buffer).digest('hex');

    if (checksum !== expectedChecksum) {
      throw new Error('Document integrity check failed.');
    }

    return buffer;
  }

  return {
    prepare,
    store,
    remove,
    read,
  };
}

module.exports = {
  createDocumentStorage,
  detectMimeType,
  MAX_FILE_SIZE,
};
