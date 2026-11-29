const fs = require('node:fs');
const path = require('node:path');

function createImportDeletion({ db, folder, current, isWriting }) {
  db.exec(`CREATE TABLE IF NOT EXISTS invoice_import_deletions (
    id TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id),
    import_key TEXT UNIQUE, invoice_id INTEGER, deleted_at TEXT NOT NULL
  );`);
  return function remove(user, input) {
    current(user);
    if (input.confirmed !== true) throw new Error('Confirm deletion of the local import.');
    const row = db.prepare('SELECT * FROM invoice_imports WHERE id=? AND user_id=?').get(input.id, user);
    if (!row) {
      if (db.prepare('SELECT id FROM invoice_import_deletions WHERE id=? AND user_id=?').get(input.id, user)) return { id: input.id, deleted: true };
      throw new Error('Import not found.');
    }
    if (isWriting(user) || row.state === 'working') throw new Error('Wait for the invoice operation to finish before deleting imports.');
    const data = JSON.parse(row.data);
    const invoiceId = Number.isSafeInteger(data.invoice_id) && data.invoice_id > 0 ? data.invoice_id : null;
    if (['png', 'jpg'].includes(row.extension)) {
      const source = path.resolve(folder, row.id + '.' + row.extension);
      if (path.dirname(source) !== path.resolve(folder)) throw new Error('Invalid source-image path.');
      fs.rmSync(source, { force: true });
    }
    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare('INSERT INTO invoice_import_deletions(id,user_id,import_key,invoice_id,deleted_at) VALUES(?,?,?,?,?)')
        .run(row.id, user, row.import_key || null, invoiceId, new Date().toISOString());
      db.prepare('DELETE FROM invoice_imports WHERE id=? AND user_id=?').run(row.id, user);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
    return { id: row.id, deleted: true };
  };
}

module.exports = { createImportDeletion };
