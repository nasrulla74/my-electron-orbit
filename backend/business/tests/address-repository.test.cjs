const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');

const { initializeBusinessSchema } = require('../database/business-schema.cjs');

const { createCompanyRepository } = require('../settings/company-repository.cjs');

const { createCustomerRepository } = require('../customers/customer-repository.cjs');

const { createAddressRepository } = require('../customers/address-repository.cjs');

test('Multiple customer addresses', () => {
  const db = new DatabaseSync(':memory:');

  try {
    db.exec('PRAGMA foreign_keys = ON');

    initializeBusinessSchema(db);

    const companies = createCompanyRepository(db);
    const customers = createCustomerRepository(db);
    const addresses = createAddressRepository(db);

    const company = companies.initialize(1);

    const customer = customers.create(company.id, {
      name: 'Test Company',
    });

    const first = addresses.create(company.id, customer.id, {
      label: 'Head Office',
      address_type: 'registered',
      address_line_1: 'Test Building',
      island: 'Male',
      is_default: true,
    });

    const second = addresses.create(company.id, customer.id, {
      label: 'Second Office',
      address_type: 'registered',
      address_line_1: 'Second Building',
    });

    const billing = addresses.create(company.id, customer.id, {
      label: 'Billing Office',
      address_type: 'billing',
      address_line_1: 'Billing Building',
      is_default: true,
    });

    assert.equal(first.is_default, 1);
    assert.equal(second.is_default, 0);
    assert.equal(billing.is_default, 1);

    assert.equal(addresses.list(company.id, customer.id).length, 3);

    addresses.setDefault(company.id, customer.id, second.id);

    assert.equal(addresses.get(company.id, customer.id, first.id).is_default, 0);

    assert.equal(addresses.get(company.id, customer.id, second.id).is_default, 1);

    assert.equal(addresses.get(company.id, customer.id, billing.id).is_default, 1);

    const updated = addresses.update(company.id, customer.id, second.id, {
      island: 'Hulhumale',
    });

    assert.equal(updated.island, 'Hulhumale');

    const otherCompany = companies.initialize(2);

    assert.throws(() => {
      addresses.list(otherCompany.id, customer.id);
    });

    addresses.remove(company.id, customer.id, first.id);

    assert.equal(addresses.list(company.id, customer.id).length, 2);
  } finally {
    db.close();
  }
});
