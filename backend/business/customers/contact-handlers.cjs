const { createContactRepository } = require('./contact-repository.cjs');

function registerContactHandlers({ db, handle, companies }) {
  const contacts = createContactRepository(db);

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

  handle('contacts:list', (ownerId, input) => {
    return contacts.list(companyId(ownerId), validId(input.customerId, 'customer ID'));
  });

  handle('contacts:get', (ownerId, input) => {
    const contact = contacts.get(
      companyId(ownerId),
      validId(input.customerId, 'customer ID'),
      validId(input.contactId, 'contact ID'),
    );

    if (!contact) {
      throw new Error('Contact not found.');
    }

    return contact;
  });

  handle('contacts:create', (ownerId, input) => {
    return contacts.create(companyId(ownerId), validId(input.customerId, 'customer ID'), input);
  });

  handle('contacts:update', (ownerId, input) => {
    return contacts.update(
      companyId(ownerId),
      validId(input.customerId, 'customer ID'),
      validId(input.contactId, 'contact ID'),
      input,
    );
  });

  handle('contacts:set-primary', (ownerId, input) => {
    return contacts.setPrimary(
      companyId(ownerId),
      validId(input.customerId, 'customer ID'),
      validId(input.contactId, 'contact ID'),
    );
  });

  handle('contacts:remove', (ownerId, input) => {
    return contacts.remove(
      companyId(ownerId),
      validId(input.customerId, 'customer ID'),
      validId(input.contactId, 'contact ID'),
    );
  });

  return contacts;
}

module.exports = {
  registerContactHandlers,
};
