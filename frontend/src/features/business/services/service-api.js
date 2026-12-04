async function request(namespace, method, ...args) {
  const api = window.orbit?.business?.[namespace];

  if (!api || typeof api[method] !== 'function') {
    throw new Error('Service catalogue is unavailable.');
  }

  const result = await api[method](...args);

  if (result.error) {
    throw new Error(result.error);
  }

  return result.data;
}

export const categoryApi = {
  list: (input = {}) => request('serviceCategories', 'list', input),

  get: (id) => request('serviceCategories', 'get', id),

  create: (input) => request('serviceCategories', 'create', input),

  update: (id, input) => request('serviceCategories', 'update', id, input),

  changeStatus: (id, status) => request('serviceCategories', 'changeStatus', id, status),
};

export const serviceApi = {
  list: (input = {}) => request('services', 'list', input),

  get: (id) => request('services', 'get', id),

  create: (input) => request('services', 'create', input),

  update: (id, input) => request('services', 'update', id, input),

  changeStatus: (id, status) => request('services', 'changeStatus', id, status),

  prices: (id) => request('services', 'prices', id),

  setPrice: (id, currency, salePriceMinor) =>
    request('services', 'setPrice', id, currency, salePriceMinor),
};
