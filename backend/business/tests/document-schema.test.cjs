const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');

const { initializeBusinessSchema } = require('../database/business-schema.cjs');

const { createCompanyRepository } = require('../settings/company-repository.cjs');

const { createCustomerRepository } = require('../customers/customer-repository.cjs');

test('Customer document schema initializes', () => {
  const db = new DatabaseSync(':memory:');

  try {
    db.exec('PRAGMA foreign_keys = ON');

    initializeBusinessSchema(db);
    initializeBusinessSchema(db);

    const tables = ['business_customer_documents', 'business_document_versions'];

    for (const name of tables) {
      const table = db
        .prepare(
          `
        SELECT name
        FROM sqlite_master
        WHERE type = 'table'
        AND name = ?
      `,
        )
        .get(name);

      assert.equal(table.name, name);
    }
  } finally {
    db.close();
  }
});

test('Customer documents and versions', () => {
  const db = new DatabaseSync(':memory:');

  try {
    db.exec('PRAGMA foreign_keys = ON');

    initializeBusinessSchema(db);

    const companies = createCompanyRepository(db);
    const customers = createCustomerRepository(db);

    const company = companies.initialize(1);

    const customer = customers.create(company.id, {
      name: 'Test Company',
    });

    const result = db
      .prepare(
        `
      INSERT INTO business_customer_documents (
        company_id,
        customer_id,
        title,
        category
      )
      VALUES (?, ?, ?, ?)
    `,
      )
      .run(company.id, customer.id, 'Company Registration Certificate', 'registration');

    const documentId = Number(result.lastInsertRowid);

    const insertVersion = db.prepare(`
      INSERT INTO business_document_versions (
        company_id,
        customer_id,
        document_id,
        version_number,
        original_filename,
        stored_filename,
        mime_type,
        file_size,
        checksum_sha256
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    insertVersion.run(
      company.id,
      customer.id,
      documentId,
      1,
      'registration.pdf',
      'test-version-1.pdf',
      'application/pdf',
      5000,
      'a'.repeat(64),
    );

    insertVersion.run(
      company.id,
      customer.id,
      documentId,
      2,
      'registration-updated.pdf',
      'test-version-2.pdf',
      'application/pdf',
      6000,
      'b'.repeat(64),
    );

    const versions = db
      .prepare(
        `
      SELECT *
      FROM business_document_versions
      WHERE document_id = ?
      ORDER BY version_number DESC
    `,
      )
      .all(documentId);

    assert.equal(versions.length, 2);
    assert.equal(versions[0].version_number, 2);

    // Prevent duplicate version numbers

    assert.throws(() => {
      insertVersion.run(
        company.id,
        customer.id,
        documentId,
        2,
        'duplicate.pdf',
        'duplicate-version.pdf',
        'application/pdf',
        1000,
        'c'.repeat(64),
      );
    });

    // Prevent cross-company document access

    const otherCompany = companies.initialize(2);

    assert.throws(() => {
      insertVersion.run(
        otherCompany.id,
        customer.id,
        documentId,
        3,
        'invalid.pdf',
        'invalid-version.pdf',
        'application/pdf',
        1000,
        'd'.repeat(64),
      );
    });
  } finally {
    db.close();
  }
});
