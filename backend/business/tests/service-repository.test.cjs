const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');

const { initializeBusinessSchema } = require('../database/business-schema.cjs');

const { createCompanyRepository } = require('../settings/company-repository.cjs');

const { createCategoryRepository } = require('../services/category-repository.cjs');

const { createServiceRepository } = require('../services/service-repository.cjs');

test('Service catalogue repository operations', () => {
  const db = new DatabaseSync(':memory:');

  try {
    db.exec('PRAGMA foreign_keys = ON');

    initializeBusinessSchema(db);

    const companies = createCompanyRepository(db);
    const categories = createCategoryRepository(db);
    const services = createServiceRepository(db);

    const company = companies.initialize(1);

    const category = categories.create(company.id, {
      name: 'Accounting Services',
    });

    const service = services.create(company.id, {
      category_id: category.id,
      code: 'ACC-001',
      name: 'Basic Accounting and Payroll',
      item_type: 'service',
      billing_type: 'recurring',
      billing_interval: 'monthly',
      unit_of_measure: 'Month',
      mvr_price_minor: 550000,
    });

    assert.equal(service.code, 'ACC-001');
    assert.equal(service.prices.length, 1);

    assert.equal(service.prices[0].sale_price_minor, 550000);

    const updated = services.update(company.id, service.id, {
      mvr_price_minor: 600000,
      usd_price_minor: 40000,
    });

    assert.equal(updated.prices.length, 2);

    assert.equal(services.list(company.id)[0].mvr_price_minor, 600000);

    assert.equal(services.list(company.id)[0].usd_price_minor, 40000);

    // Search

    assert.equal(
      services.list(company.id, {
        search: 'Payroll',
      }).length,
      1,
    );

    // Duplicate service code

    assert.throws(() => {
      services.create(company.id, {
        code: 'ACC-001',
        name: 'Duplicate service',
      });
    });

    // Invalid price and transaction rollback

    assert.throws(() => {
      services.create(company.id, {
        code: 'ACC-002',
        name: 'Invalid service',
        mvr_price_minor: -5000,
      });
    });

    assert.equal(services.list(company.id).length, 1);

    // Archive and restore

    services.changeStatus(company.id, service.id, 'archived');

    assert.equal(services.list(company.id).length, 0);

    assert.equal(
      services.list(company.id, {
        status: 'archived',
      }).length,
      1,
    );

    services.changeStatus(company.id, service.id, 'active');

    assert.equal(services.list(company.id).length, 1);

    // Company isolation

    const otherCompany = companies.initialize(2);

    assert.equal(services.get(otherCompany.id, service.id), null);

    assert.throws(() => {
      services.create(otherCompany.id, {
        code: 'OTHER-001',
        name: 'Invalid category',
        category_id: category.id,
      });
    });

    // Category management

    categories.update(company.id, category.id, {
      name: 'Professional Accounting Services',
    });

    assert.equal(categories.get(company.id, category.id).name, 'Professional Accounting Services');
  } finally {
    db.close();
  }
});
