const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const { createAccountingContext } = require('./accounting-context.cjs');
const { createAccountingCatalogue } = require('./accounting-catalogue.cjs');
const { createAccountingTransactions } = require('./accounting-transactions.cjs');

function registerAccounting({ app, ipcMain, auth, invoices, isTrustedRequest }) {
  const db = new DatabaseSync(path.join(app.getPath('userData'), 'orbit.sqlite'));

  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
  `);

  let closed = false;

  function current(userId) {
    if (closed || auth.current()?.id !== userId) {
      throw new Error('Sign in again to continue.');
    }
  }

  const context = createAccountingContext({
    db,
    invoices,
    current,
  });

  const catalogue = createAccountingCatalogue({
    db,
    invoices,
    current,
  });

  const transactions = createAccountingTransactions({
    db,
    invoices,
    current,
  });

  const actions = {
    getContext: context.getContext,
    getCatalogue: catalogue.getCatalogue,
    listTransactions: transactions.listTransactions,
    getTransaction: transactions.getTransaction,
  };

  for (const [name, action] of Object.entries(actions)) {
    ipcMain.handle(`accounting:${name}`, async (event, input = {}) => {
      if (!isTrustedRequest(event)) {
        return { error: 'Untrusted request.' };
      }

      try {
        const user = auth.current();

        if (!user) {
          throw new Error('Sign in to access Accounting.');
        }

        const data = await action(user.id, input);

        current(user.id);

        return { data };
      } catch (error) {
        return {
          error: error.message || 'Accounting request failed.',
        };
      }
    });
  }

  return {
    close() {
      if (closed) return;

      closed = true;

      for (const name of Object.keys(actions)) {
        ipcMain.removeHandler(`accounting:${name}`);
      }

      db.close();
    },
  };
}

module.exports = {
  registerAccounting,
};
