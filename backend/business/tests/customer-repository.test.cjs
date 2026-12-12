const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');

const { initializeBusinessSchema } = require('../database/business-schema.cjs');

const { createCompanyRepository } = require('../settings/company-repository.cjs');

const { createCustomerRepository } = require('../customers/customer-repository.cjs');

test('Customer repository operations', () => {
  const db = new DatabaseSync(':memory:');

  try {
    db.exec('PRAGMA foreign_keys = ON');

    initializeBusinessSchema(db);

    const companies = createCompanyRepository(db);
    const company = companies.initialize(1);

    const customers = createCustomerRepository(db);

    // Create first customer

    const first = customers.create(company.id, {
      name: 'Example Trading Pvt. Ltd.',
      customer_type: 'company',
      email: 'accounts@example.com',
      currency: 'MVR',
    });

    assert.equal(first.customer_number, 'CUST-00001');
    assert.equal(first.status, 'active');

    // Create second customer

    const second = customers.create(company.id, {
      name: 'Example Individual',
      customer_type: 'individual',
    });

    assert.equal(second.customer_number, 'CUST-00002');

    // List customers

    assert.equal(customers.list(company.id).length, 2);

    // Search

    assert.equal(
      customers.list(company.id, {
        search: 'Trading',
      }).length,
      1,
    );

    // Update

    const updated = customers.update(company.id, first.id, {
      phone: '7770000',
      payment_terms_days: 30,
    });

    assert.equal(updated.phone, '7770000');
    assert.equal(updated.payment_terms_days, 30);
    assert.equal(updated.name, first.name);

    // Archive

    customers.archive(company.id, first.id);

    assert.equal(customers.list(company.id).length, 1);

    assert.equal(
      customers.list(company.id, {
        status: 'archived',
      }).length,
      1,
    );

    // Restore

    customers.restore(company.id, first.id);

    assert.equal(customers.list(company.id).length, 2);

    // Company isolation

    const otherCompany = companies.initialize(2);

    assert.equal(customers.get(otherCompany.id, first.id), null);

    assert.throws(() => {
      customers.update(otherCompany.id, first.id, {
        name: 'Unauthorized change',
      });
    });

    // Validation

    assert.throws(() => {
      customers.create(company.id, {
        name: '',
      });
    });

    assert.throws(() => {
      customers.create(company.id, {
        name: 'Invalid email customer',
        email: 'invalid-email',
      });
    });
  } finally {
    db.close();
  }
});
