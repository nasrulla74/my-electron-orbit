async function request(method, ...args) {
  const api = window.orbit?.business?.sales;

  if (!api || typeof api[method] !== 'function') {
    throw new Error('Sales service is unavailable.');
  }

  const result = await api[method](...args);

  if (result.error) {
    throw new Error(result.error);
  }

  return result.data;
}

export const salesApi = {
  list: (input = {}) => request('list', input),

  get: (id) => request('get', id),

  create: (input) => request('create', input),

  update: (id, input) => request('update', id, input),

  markSent: (id) => request('markSent', id),

  confirm: (id) => request('confirm', id),

  cancel: (id) => request('cancel', id),

  calculate: (lines) => request('calculate', lines),
};
