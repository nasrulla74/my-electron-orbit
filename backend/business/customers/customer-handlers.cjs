const { createCustomerRepository } = require('./customer-repository.cjs');

function registerCustomerHandlers({ db, handle, companies }) {
  const customers = createCustomerRepository(db);

  function companyId(ownerId) {
    return companies.initialize(ownerId).id;
  }

  function customerId(input) {
    const id = Number(input.id);

    if (!Number.isSafeInteger(id) || id <= 0) {
      throw new Error('Invalid customer ID.');
    }

    return id;
  }

  handle('customers:list', (ownerId, input) => {
    return customers.list(companyId(ownerId), input);
  });

  handle('customers:get', (ownerId, input) => {
    const customer = customers.get(companyId(ownerId), customerId(input));

    if (!customer) {
      throw new Error('Customer not found.');
    }

    return customer;
  });

  handle('customers:create', (ownerId, input) => {
    return customers.create(companyId(ownerId), input);
  });

  handle('customers:update', (ownerId, input) => {
    return customers.update(companyId(ownerId), customerId(input), input);
  });

  handle('customers:archive', (ownerId, input) => {
    return customers.archive(companyId(ownerId), customerId(input));
  });

  handle('customers:restore', (ownerId, input) => {
    return customers.restore(companyId(ownerId), customerId(input));
  });

  handle('customers:change-status', (ownerId, input) => {
    return customers.changeStatus(companyId(ownerId), customerId(input), input.status);
  });

  return customers;
}

module.exports = {
  registerCustomerHandlers,
};
