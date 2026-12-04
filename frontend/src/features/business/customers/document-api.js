async function request(method, ...args) {
  const api = window.orbit?.business?.documents;

  if (!api) {
    throw new Error('Document service is unavailable.');
  }

  const result = await api[method](...args);

  if (result.error) {
    throw new Error(result.error);
  }

  return result.data;
}

export const documentApi = {
  list: (customerId, input = {}) => request('list', customerId, input),
  get: (customerId, documentId) => request('get', customerId, documentId),
  create: (customerId, input) => request('create', customerId, input),
  update: (customerId, documentId, input) => request('update', customerId, documentId, input),
  archive: (customerId, documentId) => request('archive', customerId, documentId),
  restore: (customerId, documentId) => request('restore', customerId, documentId),
  versions: (customerId, documentId) => request('versions', customerId, documentId),
  upload: (customerId, documentId, input = {}) => request('upload', customerId, documentId, input),
  download: (customerId, documentId, versionId) =>
    request('download', customerId, documentId, versionId),
  preview: (customerId, documentId, versionId) =>
    request('preview', customerId, documentId, versionId),
};
