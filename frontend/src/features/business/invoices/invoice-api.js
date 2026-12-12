async function request(method, ...args) {
  const api = window.orbit?.business?.invoices;

  if (!api || typeof api[method] !== 'function') {
    throw new Error('Invoice service is unavailable.');
  }

  const result = await api[method](...args);

  if (result.error) {
    throw new Error(result.error);
  }

  return result.data;
}

export const invoiceApi = {
  list: (input = {}) => request('list', input),

  get: (id) => request('get', id),

  create: (input) => request('create', input),

  update: (id, input) => request('update', id, input),

  cancel: (id) => request('cancel', id),

  fromSale: (orderId, input = {}) => request('fromSale', orderId, input),

  calculate: (lines) => request('calculate', lines),
};
