const { SUPPORTED_VERSIONS, createModernAdapter } = require('./adapters/odoo-modern.cjs');

function resolveAccountingAdapter(version) {
  const major = Number(version);

  if (!Number.isSafeInteger(major)) {
    throw new Error('Invalid Odoo version.');
  }

  if (SUPPORTED_VERSIONS.includes(major)) {
    return createModernAdapter(major);
  }

  throw new Error(`Odoo ${major} accounting adapter is not supported yet.`);
}

module.exports = {
  resolveAccountingAdapter,
};
