const { createServiceRepository } = require('./service-repository.cjs');

const { createCategoryRepository } = require('./category-repository.cjs');

function registerServiceHandlers({ db, handle, companies }) {
  const services = createServiceRepository(db);
  const categories = createCategoryRepository(db);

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

  // Categories

  handle('service-categories:list', (ownerId, input) => {
    return categories.list(companyId(ownerId), input.status || 'active');
  });

  handle('service-categories:get', (ownerId, input) => {
    const category = categories.get(companyId(ownerId), validId(input.id, 'category ID'));

    if (!category) {
      throw new Error('Category not found.');
    }

    return category;
  });

  handle('service-categories:create', (ownerId, input) => {
    return categories.create(companyId(ownerId), input);
  });

  handle('service-categories:update', (ownerId, input) => {
    return categories.update(companyId(ownerId), validId(input.id, 'category ID'), input);
  });

  handle('service-categories:change-status', (ownerId, input) => {
    return categories.changeStatus(
      companyId(ownerId),
      validId(input.id, 'category ID'),
      input.status,
    );
  });

  // Products and services

  handle('services:list', (ownerId, input) => {
    return services.list(companyId(ownerId), input);
  });

  handle('services:get', (ownerId, input) => {
    const company = companyId(ownerId);
    const id = validId(input.id, 'service ID');

    const service = services.get(company, id);

    if (!service) {
      throw new Error('Service not found.');
    }

    return {
      ...service,
      prices: services.prices(company, id),
    };
  });

  handle('services:create', (ownerId, input) => {
    return services.create(companyId(ownerId), input);
  });

  handle('services:update', (ownerId, input) => {
    return services.update(companyId(ownerId), validId(input.id, 'service ID'), input);
  });

  handle('services:change-status', (ownerId, input) => {
    return services.changeStatus(companyId(ownerId), validId(input.id, 'service ID'), input.status);
  });

  handle('services:prices', (ownerId, input) => {
    return services.prices(companyId(ownerId), validId(input.id, 'service ID'));
  });

  handle('services:set-price', (ownerId, input) => {
    return services.setPrice(
      companyId(ownerId),
      validId(input.id, 'service ID'),
      input.currency,
      input.sale_price_minor,
    );
  });

  return {
    services,
    categories,
  };
}

module.exports = {
  registerServiceHandlers,
};
