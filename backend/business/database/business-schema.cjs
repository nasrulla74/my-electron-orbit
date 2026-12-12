const { initializeCustomerSchema } = require('../customers/customer-schema.cjs');
const { initializeAddressSchema } = require('../customers/address-schema.cjs');
const { initializeDocumentSchema } = require('../documents/document-schema.cjs');
const { initializeServiceSchema } = require('../services/service-schema.cjs');
const { initializeSalesSchema } = require('../sales/sales-schema.cjs');
const { initializeInvoiceSchema } = require('../invoices/invoice-schema.cjs');
const { initializeAccountingSchema } = require('../accounting/accounting-schema.cjs');
const { initializeInvoiceAccountingSchema } = require('../invoices/invoice-accounting-schema.cjs');

function initializeBusinessSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS business_companies (
      id INTEGER PRIMARY KEY,
      owner_id INTEGER NOT NULL UNIQUE,
      name TEXT NOT NULL,
      registration_number TEXT,
      tin TEXT,
      email TEXT,
      phone TEXT,
      website TEXT,
      address TEXT,
      country TEXT NOT NULL DEFAULT 'Maldives',
      currency TEXT NOT NULL DEFAULT 'MVR',
      timezone TEXT NOT NULL DEFAULT 'Indian/Maldives',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS business_sequences (
  company_id INTEGER NOT NULL,
  document_type TEXT NOT NULL,
  sequence_year INTEGER NOT NULL,
  last_number INTEGER NOT NULL DEFAULT 0
    CHECK (last_number >= 0),

  PRIMARY KEY (
    company_id,
    document_type,
    sequence_year
  ),

  FOREIGN KEY (company_id)
    REFERENCES business_companies(id)
);
  `);

  initializeCustomerSchema(db);
  initializeAddressSchema(db);
  initializeDocumentSchema(db);
  initializeServiceSchema(db);
  initializeSalesSchema(db);
  initializeInvoiceSchema(db);
  initializeAccountingSchema(db);
  initializeInvoiceAccountingSchema(db);
}

module.exports = {
  initializeBusinessSchema,
};
