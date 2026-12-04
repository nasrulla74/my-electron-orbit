async function request(method, ...args) {
  const api = window.orbit?.business?.addresses;

  if (!api) {
    throw new Error('Address service is unavailable.');
  }

  const result = await api[method](...args);

  if (result.error) {
    throw new Error(result.error);
  }

  return result.data;
}

export const addressApi = {
  list: (customerId) => request('list', customerId),

  get: (customerId, addressId) => request('get', customerId, addressId),

  create: (customerId, input) => request('create', customerId, input),

  update: (customerId, addressId, input) => request('update', customerId, addressId, input),

  setDefault: (customerId, addressId) => request('setDefault', customerId, addressId),

  remove: (customerId, addressId) => request('remove', customerId, addressId),
};
