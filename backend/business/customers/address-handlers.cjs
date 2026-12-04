const { createAddressRepository } = require('./address-repository.cjs');

function registerAddressHandlers({ db, handle, companies }) {
  const addresses = createAddressRepository(db);

  function companyId(ownerId) {
    return companies.initialize(ownerId).id;
  }

  function validId(value, label) {
    const id = Number(value);

    if (!Number.isSafeInteger(id) || id <= 0) {
      throw new Error(`Invalid ${label}.`);
    }

    return id;
  }

  handle('addresses:list', (ownerId, input) => {
    return addresses.list(companyId(ownerId), validId(input.customerId, 'customer ID'));
  });

  handle('addresses:get', (ownerId, input) => {
    const address = addresses.get(
      companyId(ownerId),
      validId(input.customerId, 'customer ID'),
      validId(input.addressId, 'address ID'),
    );

    if (!address) {
      throw new Error('Address not found.');
    }

    return address;
  });

  handle('addresses:create', (ownerId, input) => {
    return addresses.create(companyId(ownerId), validId(input.customerId, 'customer ID'), input);
  });

  handle('addresses:update', (ownerId, input) => {
    return addresses.update(
      companyId(ownerId),
      validId(input.customerId, 'customer ID'),
      validId(input.addressId, 'address ID'),
      input,
    );
  });

  handle('addresses:set-default', (ownerId, input) => {
    return addresses.setDefault(
      companyId(ownerId),
      validId(input.customerId, 'customer ID'),
      validId(input.addressId, 'address ID'),
    );
  });

  handle('addresses:remove', (ownerId, input) => {
    return addresses.remove(
      companyId(ownerId),
      validId(input.customerId, 'customer ID'),
      validId(input.addressId, 'address ID'),
    );
  });

  return addresses;
}

module.exports = {
  registerAddressHandlers,
};
