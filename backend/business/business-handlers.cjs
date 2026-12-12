const path = require('node:path');
const { registerCustomerHandlers } = require('./customers/customer-handlers.cjs');
const { createBusinessDatabase } = require('./database/business-database.cjs');
const { initializeBusinessSchema } = require('./database/business-schema.cjs');
const { createCompanyRepository } = require('./settings/company-repository.cjs');
const { registerContactHandlers } = require('./customers/contact-handlers.cjs');
const { registerAddressHandlers } = require('./customers/address-handlers.cjs');
const { registerDocumentHandlers } = require('./documents/document-handlers.cjs');
const { registerServiceHandlers } = require('./services/service-handlers.cjs');
const { registerSalesHandlers } = require('./sales/sales-handlers.cjs');
const { registerInvoiceHandlers } = require('./invoices/invoice-handlers.cjs');
const { dialog } = require('electron');

function registerBusiness({ app, ipcMain, auth, isTrustedRequest }) {
  const databasePath = path.join(app.getPath('userData'), 'business', 'appeul-business.sqlite');

  const db = createBusinessDatabase(databasePath);

  initializeBusinessSchema(db);

  const companies = createCompanyRepository(db);

  function handle(channel, operation) {
    ipcMain.handle(`business:${channel}`, async (event, input) => {
      if (!isTrustedRequest(event)) {
        return { error: 'Untrusted request.' };
      }

      try {
        const user = auth.current();

        if (!user) {
          throw new Error('Authentication required.');
        }

        const data = await operation(user.id, input ?? {});

        return { data };
      } catch (error) {
        return {
          error: error.message || 'Business request failed.',
        };
      }
    });
  }

  handle('company:get', (ownerId) => {
    return companies.initialize(ownerId);
  });

  handle('company:update', (ownerId, input) => {
    return companies.update(ownerId, input);
  });

  registerCustomerHandlers({
    db,
    handle,
    companies,
  });
  registerContactHandlers({
    db,
    handle,
    companies,
  });

  registerAddressHandlers({
    db,
    handle,
    companies,
  });
  registerDocumentHandlers({
    app,
    dialog,
    auth,
    db,
    handle,
    companies,
  });
  registerServiceHandlers({
    db,
    handle,
    companies,
  });

  registerSalesHandlers({
    db,
    handle,
    companies,
  });
  registerInvoiceHandlers({
    db,
    handle,
    companies,
  });
  return {
    close() {
      db.close();
    },
  };
}

module.exports = {
  registerBusiness,
};
