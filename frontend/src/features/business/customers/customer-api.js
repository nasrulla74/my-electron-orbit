async function request(method, ...args) {
  const api = window.orbit?.business?.customers;

  if (!api) {
    throw new Error('Customer service is unavailable.');
  }

  const result = await api[method](...args);

  if (result.error) {
    throw new Error(result.error);
  }

  return result.data;
}

export const customerApi = {
  list: (input = {}) => request('list', input),

  get: (id) => request('get', id),

  create: (input) => request('create', input),

  update: (id, input) => request('update', id, input),

  archive: (id) => request('archive', id),

  restore: (id) => request('restore', id),

  changeStatus: (id, status) => request('changeStatus', id, status),
};
