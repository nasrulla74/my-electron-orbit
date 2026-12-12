const { test } = require('node:test');
const assert = require('node:assert/strict');

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { DatabaseSync } = require('node:sqlite');

const { initializeBusinessSchema } = require('../database/business-schema.cjs');

const { createCompanyRepository } = require('../settings/company-repository.cjs');

const { createCustomerRepository } = require('../customers/customer-repository.cjs');

const { createDocumentRepository } = require('../documents/document-repository.cjs');

const { createDocumentStorage } = require('../documents/document-storage.cjs');

const { createDocumentVersionService } = require('../documents/document-version-service.cjs');

test('Document storage and version management', () => {
  const tempDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'appeul-documents-'));

  const db = new DatabaseSync(':memory:');

  try {
    db.exec('PRAGMA foreign_keys = ON');

    initializeBusinessSchema(db);

    const companies = createCompanyRepository(db);
    const customers = createCustomerRepository(db);
    const documents = createDocumentRepository(db);

    const storage = createDocumentStorage(path.join(tempDirectory, 'storage'));

    const versions = createDocumentVersionService(db, storage);

    const company = companies.initialize(1);

    const customer = customers.create(company.id, {
      name: 'Test Company',
    });

    const document = documents.create(company.id, customer.id, {
      title: 'Registration certificate',
      category: 'registration',
    });

    const firstFile = path.join(tempDirectory, 'registration.pdf');

    const secondFile = path.join(tempDirectory, 'renewal.pdf');

    // Synthetic files for signature validation tests.

    fs.writeFileSync(firstFile, '%PDF-1.7\nTest document version 1');

    fs.writeFileSync(secondFile, '%PDF-1.7\nTest document version 2');

    const first = versions.upload(company.id, customer.id, document.id, firstFile);

    assert.equal(first.version_number, 1);
    assert.equal(first.mime_type, 'application/pdf');
    assert.equal(first.checksum_sha256.length, 64);

    // Duplicate prevention.

    assert.throws(() => {
      versions.upload(company.id, customer.id, document.id, firstFile);
    }, /already been uploaded/);

    const second = versions.upload(company.id, customer.id, document.id, secondFile, {
      issue_date: '2026-12-01',
      expiry_date: '2027-12-01',
    });

    assert.equal(second.version_number, 2);

    assert.equal(documents.versions(company.id, customer.id, document.id).length, 2);

    const updatedDocument = documents.get(company.id, customer.id, document.id);

    assert.equal(updatedDocument.expiry_date, '2027-12-01');

    // Read previous version.

    const previous = versions.read(company.id, customer.id, document.id, first.id);

    assert.equal(previous.buffer.toString(), '%PDF-1.7\nTest document version 1');

    // Invalid file.

    const invalidFile = path.join(tempDirectory, 'invalid.pdf');

    fs.writeFileSync(invalidFile, 'Invalid PDF');

    assert.throws(() => {
      storage.prepare(invalidFile);
    });

    // Company isolation.

    const otherCompany = companies.initialize(2);

    assert.throws(() => {
      versions.read(otherCompany.id, customer.id, document.id, first.id);
    });

    // Archived document protection.

    documents.archive(company.id, customer.id, document.id);

    assert.throws(() => {
      versions.upload(company.id, customer.id, document.id, secondFile);
    });
  } finally {
    db.close();

    fs.rmSync(tempDirectory, {
      recursive: true,
      force: true,
    });
  }
});
