const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');

function createInvoiceAttachments({ folder, api, exclusive, invoice, mutate, update, id }) {
  async function prepare(call, row) {
    const filename = path.join(folder, row.id + '.' + row.extension);
    let source;
    try {
      if (fs.statSync(filename).size > 15 * 1024 * 1024) throw new Error();
      source = fs.readFileSync(filename);
      if (!source.length) throw new Error();
    } catch { throw new Error('The local source image is missing or invalid. Inspect the existing invoice in Odoo.'); }
    const fields = await call('ir.attachment', 'fields_get', [], { attributes: ['type'] });
    const field = fields.datas?.type === 'binary' ? 'datas' : fields.raw?.type === 'binary' ? 'raw' : '';
    if (!field) throw new Error('Odoo did not expose a supported attachment binary field. Check attachment access rights.');
    return {
      checksum: createHash('sha1').update(source).digest('hex'),
      values: { name: row.filename, type: 'binary', [field]: source.toString('base64'),
        mimetype: row.extension === 'png' ? 'image/png' : 'image/jpeg', res_model: 'account.move' },
      options: { context: { image_no_postprocess: true } },
    };
  }
  return {
    prepare,
    async recover(user, input, signal) {
      if (input.confirmed !== true) throw new Error('Confirm recovery of the existing draft.');
      return exclusive(user, input.id, async row => {
        if (!['failed', 'uncertain'].includes(row.state) || row.step !== 'ir.attachment.create'
            || !row.data.invoice_id || !row.data.input) {
          throw new Error('Only an attachment failure with a confirmed existing invoice can be recovered here.');
        }
        const uncertain = row.state === 'uncertain';
        const saved = row.data.input;
        const { client, profile, check } = await api(user, saved.connection, signal);
        if (profile.revision !== saved.revision) throw new Error('Connection changed. Inspect the existing invoice directly in Odoo.');
        const call = client.company(saved.company);
        const move = await invoice(call, id(row.data.invoice_id));
        if (move.state !== 'draft') throw new Error('The existing invoice is no longer a draft. Check its posting and payments directly in Odoo.');
        if (move.company_id[0] !== saved.company || move.move_type !== saved.kind || move.currency_id[0] !== saved.currency
            || move.partner_id[0] !== row.data.partner || move.journal_id[0] !== saved.journal) {
          throw new Error('The invoice identity differs from this import. Inspect it in Odoo before continuing.');
        }
        const image = await prepare(call, row);
        const existing = await call('ir.attachment', 'search_read', [[
          ['res_model', '=', 'account.move'], ['res_id', '=', move.id], ['checksum', '=', image.checksum],
        ]], { fields: ['name'], limit: 2 });
        check();
        if (!existing.length && uncertain) throw new Error('Attachment delivery is uncertain and no exact source-image match was found. Inspect the attachments in Odoo; no upload was retried.');
        row.data.attachment_id = existing.length ? id(existing[0].id) : id(await mutate(user, profile, row, call,
          'ir.attachment', 'create', [{ ...image.values, res_id: move.id }], image.options));
        row.data.invoice = move;
        row.data.total_matches = Math.abs(move.amount_total - saved.total) < saved.rounding / 2 + 0.000001;
        row.data.attachment_recovered_at = new Date().toISOString();
        delete row.data.simple_plan;
        update(row, 'draft', row.data.total_matches
          ? 'Existing draft recovered. Review posting and payment.'
          : 'Existing draft recovered. Correct its total in Odoo before posting.');
        return row;
      });
    },
  };
}

module.exports = { createInvoiceAttachments };
