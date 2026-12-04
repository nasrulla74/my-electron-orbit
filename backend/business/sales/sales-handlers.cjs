const { createSalesRepository } = require('./sales-repository.cjs');

const { validId } = require('./sales-validation.cjs');

const { calculateTransaction } = require('../calculations/transaction-calculator.cjs');

function registerSalesHandlers({ db, handle, companies }) {
  const sales = createSalesRepository(db);

  function companyId(ownerId) {
    return companies.initialize(ownerId).id;
  }

  handle('sales:list', (ownerId, input) => {
    return sales.list(companyId(ownerId), input);
  });

  handle('sales:get', (ownerId, input) => {
    const order = sales.get(companyId(ownerId), validId(input.id, 'sales order ID'));

    if (!order) {
      throw new Error('Sales order not found.');
    }

    return order;
  });

  handle('sales:create', (ownerId, input) => {
    return sales.create(companyId(ownerId), input);
  });

  handle('sales:update', (ownerId, input) => {
    return sales.update(companyId(ownerId), validId(input.id, 'sales order ID'), input);
  });

  handle('sales:mark-sent', (ownerId, input) => {
    return sales.markSent(companyId(ownerId), validId(input.id, 'sales order ID'));
  });

  handle('sales:confirm', (ownerId, input) => {
    return sales.confirm(companyId(ownerId), validId(input.id, 'sales order ID'));
  });

  handle('sales:cancel', (ownerId, input) => {
    return sales.cancel(companyId(ownerId), validId(input.id, 'sales order ID'));
  });

  handle('sales:calculate', (ownerId, input) => {
    const result = calculateTransaction(input.lines);

    return {
      lines: result.lines,
      totals: result.totals,
    };
  });

  return sales;
}

module.exports = {
  registerSalesHandlers,
};
