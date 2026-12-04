const { createInvoiceRepository } = require('./invoice-repository.cjs');

const { createSalesInvoiceService } = require('./sales-invoice-service.cjs');

const { validId } = require('../sales/sales-validation.cjs');

const { calculateTransaction } = require('../calculations/transaction-calculator.cjs');

function registerInvoiceHandlers({ db, handle, companies }) {
  const invoices = createInvoiceRepository(db);
  const conversion = createSalesInvoiceService(db);

  function companyId(ownerId) {
    return companies.initialize(ownerId).id;
  }

  handle('invoices:list', (ownerId, input) => {
    return invoices.list(companyId(ownerId), input);
  });

  handle('invoices:get', (ownerId, input) => {
    const invoice = invoices.get(companyId(ownerId), validId(input.id, 'invoice ID'));

    if (!invoice) {
      throw new Error('Invoice not found.');
    }

    return invoice;
  });

  handle('invoices:create', (ownerId, input) => {
    return invoices.create(companyId(ownerId), input);
  });

  handle('invoices:update', (ownerId, input) => {
    return invoices.update(companyId(ownerId), validId(input.id, 'invoice ID'), input);
  });

  handle('invoices:cancel', (ownerId, input) => {
    return invoices.cancel(companyId(ownerId), validId(input.id, 'invoice ID'));
  });

  handle('invoices:from-sale', (ownerId, input) => {
    return conversion.createFromSalesOrder(
      companyId(ownerId),
      validId(input.orderId, 'sales order ID'),
      input,
    );
  });

  handle('invoices:calculate', (ownerId, input) => {
    return calculateTransaction(input.lines);
  });

  return invoices;
}

module.exports = {
  registerInvoiceHandlers,
};
