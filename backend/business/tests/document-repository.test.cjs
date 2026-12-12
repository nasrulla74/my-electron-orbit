const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');

const { initializeBusinessSchema } = require('../database/business-schema.cjs');

const { createCompanyRepository } = require('../settings/company-repository.cjs');

const { createCustomerRepository } = require('../customers/customer-repository.cjs');

const { createDocumentRepository } = require('../documents/document-repository.cjs');

test('Customer document repository', () => {
  const db = new DatabaseSync(':memory:');

  try {
    db.exec('PRAGMA foreign_keys = ON');

    initializeBusinessSchema(db);

    const companies = createCompanyRepository(db);
    const customers = createCustomerRepository(db);
    const documents = createDocumentRepository(db);

    const company = companies.initialize(1);

    const customer = customers.create(company.id, {
      name: 'Test Company Pvt. Ltd.',
    });

    const document = documents.create(company.id, customer.id, {
      title: 'Company Registration',
      category: 'registration',
      reference_number: 'C-TEST-001',
      issue_date: '2026-01-01',
    });

    assert.equal(document.title, 'Company Registration');
    assert.equal(document.status, 'active');

    const agreement = documents.create(company.id, customer.id, {
      title: 'Accounting Service Agreement',
      category: 'agreement',
      issue_date: '2026-01-01',
      expiry_date: '2026-12-31',
    });

    // List documents

    assert.equal(documents.list(company.id, customer.id).length, 2);

    // Filter documents

    assert.equal(
      documents.list(company.id, customer.id, {
        category: 'agreement',
      }).length,
      1,
    );

    // Search documents

    assert.equal(
      documents.list(company.id, customer.id, {
        search: 'Registration',
      }).length,
      1,
    );

    // Update document

    const updated = documents.update(company.id, customer.id, agreement.id, {
      expiry_date: '2027-12-31',
    });

    assert.equal(updated.expiry_date, '2027-12-31');

    // Archive document

    documents.archive(company.id, customer.id, document.id);

    assert.equal(documents.list(company.id, customer.id).length, 1);

    assert.equal(
      documents.list(company.id, customer.id, {
        status: 'archived',
      }).length,
      1,
    );

    // Restore document

    documents.restore(company.id, customer.id, document.id);

    assert.equal(documents.list(company.id, customer.id).length, 2);

    // Empty version history

    assert.deepEqual(documents.versions(company.id, customer.id, document.id), []);

    // Invalid date range

    assert.throws(() => {
      documents.create(company.id, customer.id, {
        title: 'Invalid document',
        issue_date: '2026-12-31',
        expiry_date: '2026-01-01',
      });
    });

    // Invalid calendar date

    assert.throws(() => {
      documents.create(company.id, customer.id, {
        title: 'Invalid date',
        issue_date: '2026-02-30',
      });
    });

    // Company isolation

    const otherCompany = companies.initialize(2);

    assert.equal(documents.get(otherCompany.id, customer.id, document.id), null);

    assert.throws(() => {
      documents.archive(otherCompany.id, customer.id, document.id);
    });

    // Customer isolation

    const otherCustomer = customers.create(company.id, {
      name: 'Another Customer',
    });

    assert.equal(documents.get(company.id, otherCustomer.id, document.id), null);
  } finally {
    db.close();
  }
});
