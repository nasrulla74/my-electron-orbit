const path = require('node:path');
const fs = require('node:fs');

const { createDocumentRepository } = require('./document-repository.cjs');

const { createDocumentStorage } = require('./document-storage.cjs');

const { createDocumentVersionService } = require('./document-version-service.cjs');

function registerDocumentHandlers({ app, dialog, auth, db, handle, companies }) {
  const documents = createDocumentRepository(db);

  const storage = createDocumentStorage(
    path.join(app.getPath('userData'), 'business', 'documents'),
  );

  const versions = createDocumentVersionService(db, storage);

  function companyId(ownerId) {
    return companies.initialize(ownerId).id;
  }

  function validId(value, label) {
    const id = Number(value);

    if (!Number.isSafeInteger(id) || id <= 0) {
      throw new Error(`Invalid ${label}.`);
    }

    return id;
  }

  function verifySession(ownerId) {
    if (auth.current()?.id !== ownerId) {
      throw new Error('Your session has changed.');
    }
  }

  handle('documents:list', (ownerId, input) => {
    return documents.list(companyId(ownerId), validId(input.customerId, 'customer ID'), input);
  });

  handle('documents:get', (ownerId, input) => {
    const document = documents.get(
      companyId(ownerId),
      validId(input.customerId, 'customer ID'),
      validId(input.documentId, 'document ID'),
    );

    if (!document) {
      throw new Error('Document not found.');
    }

    return document;
  });

  handle('documents:create', (ownerId, input) => {
    return documents.create(companyId(ownerId), validId(input.customerId, 'customer ID'), input);
  });

  handle('documents:update', (ownerId, input) => {
    return documents.update(
      companyId(ownerId),
      validId(input.customerId, 'customer ID'),
      validId(input.documentId, 'document ID'),
      input,
    );
  });

  handle('documents:archive', (ownerId, input) => {
    return documents.archive(
      companyId(ownerId),
      validId(input.customerId, 'customer ID'),
      validId(input.documentId, 'document ID'),
    );
  });

  handle('documents:restore', (ownerId, input) => {
    return documents.restore(
      companyId(ownerId),
      validId(input.customerId, 'customer ID'),
      validId(input.documentId, 'document ID'),
    );
  });

  handle('documents:versions', (ownerId, input) => {
    return documents.versions(
      companyId(ownerId),
      validId(input.customerId, 'customer ID'),
      validId(input.documentId, 'document ID'),
    );
  });

  handle('documents:upload', async (ownerId, input) => {
    const company = companyId(ownerId);

    const customerId = validId(input.customerId, 'customer ID');

    const documentId = validId(input.documentId, 'document ID');

    const document = documents.get(company, customerId, documentId);

    if (!document || document.status !== 'active') {
      throw new Error('Active document not found.');
    }

    const result = await dialog.showOpenDialog({
      title: 'Select customer document',

      properties: ['openFile'],

      filters: [
        {
          name: 'Supported documents',
          extensions: ['pdf', 'jpg', 'jpeg', 'png'],
        },
      ],
    });

    if (result.canceled || !result.filePaths.length) {
      return { canceled: true };
    }

    verifySession(ownerId);

    const version = versions.upload(company, customerId, documentId, result.filePaths[0], input);

    return {
      canceled: false,
      version,
    };
  });

  handle('documents:preview', (ownerId, input) => {
    const file = versions.read(
      companyId(ownerId),
      validId(input.customerId, 'customer ID'),
      validId(input.documentId, 'document ID'),
      validId(input.versionId, 'version ID'),
    );

    return {
      filename: file.filename,
      mime_type: file.mime_type,
      content: file.buffer.toString('base64'),
    };
  });

  handle('documents:download', async (ownerId, input) => {
    const company = companyId(ownerId);
    const customerId = validId(input.customerId, 'customer ID');
    const documentId = validId(input.documentId, 'document ID');
    const versionId = validId(input.versionId, 'version ID');
    const file = versions.read(company, customerId, documentId, versionId);
    const result = await dialog.showSaveDialog({
      title: 'Save customer document',

      defaultPath: path.basename(file.filename),
    });

    if (result.canceled || !result.filePath) {
      return { canceled: true };
    }

    verifySession(ownerId);

    fs.writeFileSync(result.filePath, file.buffer, { flag: 'wx' });

    return {
      canceled: false,
      success: true,
    };
  });

  return documents;
}

module.exports = {
  registerDocumentHandlers,
};
