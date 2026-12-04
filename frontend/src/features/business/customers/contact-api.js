async function request(method, ...args) {
  const api = window.orbit?.business?.contacts;

  if (!api) {
    throw new Error('Contact service is unavailable.');
  }

  const result = await api[method](...args);

  if (result.error) {
    throw new Error(result.error);
  }

  return result.data;
}

export const contactApi = {
  list: (customerId) => request('list', customerId),

  get: (customerId, contactId) => request('get', customerId, contactId),

  create: (customerId, input) => request('create', customerId, input),

  update: (customerId, contactId, input) => request('update', customerId, contactId, input),

  setPrimary: (customerId, contactId) => request('setPrimary', customerId, contactId),

  remove: (customerId, contactId) => request('remove', customerId, contactId),
};
