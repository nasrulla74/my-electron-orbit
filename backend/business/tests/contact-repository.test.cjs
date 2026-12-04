const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');

const { initializeBusinessSchema } = require('../database/business-schema.cjs');

const { createCompanyRepository } = require('../settings/company-repository.cjs');

const { createCustomerRepository } = require('../customers/customer-repository.cjs');

const { createContactRepository } = require('../customers/contact-repository.cjs');

test('Customer contact management', () => {
  const db = new DatabaseSync(':memory:');

  try {
    db.exec('PRAGMA foreign_keys = ON');

    initializeBusinessSchema(db);

    const companies = createCompanyRepository(db);
    const customers = createCustomerRepository(db);
    const contacts = createContactRepository(db);

    const company = companies.initialize(1);

    const customer = customers.create(company.id, {
      name: 'Example Company Pvt. Ltd.',
    });

    const first = contacts.create(company.id, customer.id, {
      name: 'Example Director',
      designation: 'Director',
      email: 'director@example.com',
      is_primary: true,
    });

    assert.equal(first.is_primary, 1);

    const second = contacts.create(company.id, customer.id, {
      name: 'Example Accountant',
      designation: 'Accountant',
    });

    assert.equal(second.is_primary, 0);

    assert.equal(contacts.list(company.id, customer.id).length, 2);

    contacts.setPrimary(company.id, customer.id, second.id);

    assert.equal(contacts.get(company.id, customer.id, first.id).is_primary, 0);

    assert.equal(contacts.get(company.id, customer.id, second.id).is_primary, 1);

    const updated = contacts.update(company.id, customer.id, second.id, {
      phone: '7770000',
    });

    assert.equal(updated.phone, '7770000');

    // Company isolation

    const otherCompany = companies.initialize(2);

    assert.throws(() => {
      contacts.list(otherCompany.id, customer.id);
    });

    assert.throws(() => {
      contacts.update(otherCompany.id, customer.id, second.id, { name: 'Unauthorized change' });
    });

    // Customer isolation

    const otherCustomer = customers.create(company.id, {
      name: 'Another Customer',
    });

    assert.equal(contacts.get(company.id, otherCustomer.id, second.id), null);

    // Validation

    assert.throws(() => {
      contacts.create(company.id, customer.id, {
        name: '',
      });
    });

    // Remove contact

    contacts.remove(company.id, customer.id, first.id);

    assert.equal(contacts.list(company.id, customer.id).length, 1);
  } finally {
    db.close();
  }
});
