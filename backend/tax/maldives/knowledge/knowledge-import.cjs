const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');

const { getMiraSource } = require('./mira-downloader.cjs');

const { storeKnowledgeDocument } = require('./knowledge-storage.cjs');

const MAX_FILE_SIZE = 20 * 1024 * 1024;

function createKnowledgeImport({ db, current, dialog }) {
  async function importPdf(userId, input) {
    current(userId);

    const source = getMiraSource(input.source_id);

    const title = String(input.title || '').trim();

    if (!title || title.length > 250) {
      throw new Error('Enter a valid document title.');
    }

    const language = input.language || 'en';

    if (!['en', 'dv'].includes(language)) {
      throw new Error('Select a supported language.');
    }

    const result = await dialog.showOpenDialog({
      title: 'Import MIRA document',

      properties: ['openFile'],

      filters: [
        {
          name: 'PDF documents',
          extensions: ['pdf'],
        },
      ],
    });

    current(userId);

    if (result.canceled || result.filePaths.length === 0) {
      return {
        status: 'cancelled',
      };
    }

    const filePath = result.filePaths[0];
    const file = await fs.open(filePath, 'r');

    let content;

    try {
      const stats = await file.stat();

      if (!stats.isFile() || stats.size === 0 || stats.size > MAX_FILE_SIZE) {
        throw new Error('Select a PDF document smaller than 20 MB.');
      }

      const buffer = Buffer.alloc(MAX_FILE_SIZE + 1);

      let offset = 0;

      while (offset < buffer.length) {
        const { bytesRead } = await file.read(buffer, offset, buffer.length - offset, offset);

        if (bytesRead === 0) break;

        offset += bytesRead;
      }

      if (offset === 0 || offset > MAX_FILE_SIZE) {
        throw new Error('Invalid document size.');
      }

      content = buffer.subarray(0, offset);
    } finally {
      await file.close();
    }

    if (content.subarray(0, 5).toString() !== '%PDF-') {
      throw new Error('Selected file is not a valid PDF.');
    }

    current(userId);

    const contentHash = createHash('sha256').update(content).digest('hex');

    const documentKey = createHash('sha256')
      .update(title.normalize('NFKC').toLowerCase())
      .digest('hex');

    const stored = storeKnowledgeDocument(db, {
      source_id: source.id,
      source_url: source.url,
      document_key: `pdf-${documentKey}`,
      title,
      language,

      content,
      content_type: 'application/pdf',
      content_hash: contentHash,

      acquisition_method: 'manual',
      original_filename: path.basename(filePath),

      retrieved_at: new Date().toISOString(),
    });

    return {
      ...stored,
      title,
      size_bytes: content.length,
    };
  }

  return {
    importPdf,
  };
}

module.exports = {
  createKnowledgeImport,
};
