const { parse, money, paymentDefaults } = require('./review-text.cjs');

function localToday(now = new Date()) {
  return now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0') + '-' + String(now.getDate()).padStart(2, '0');
}

function fillVendorBlanks(review, now = new Date()) {
  const parsed = parse(review, true, true);
  const today = localToday(now);
  let product = 0;
  const filled = review.split(/\r?\n/).map(line => {
    const match = line.match(/^\s*([^:]+):\s*(.*?)\s*$/);
    if (!match) return line;
    const key = match[1].trim().toLowerCase();
    if (key === 'product') {
      const item = parsed.lines[product++];
      if (!Object.hasOwn(item, 'taxes')) return line + '\nTaxes: None';
    }
    if (match[2]) return line;
    if (key === 'invoice date') return 'Invoice date: ' + today;
    if (key === 'due date') return 'Due date: ' + today;
    if (key === 'taxes') return 'Taxes: None';
    return line;
  });
  if (!Object.hasOwn(parsed, 'date')) filled.push('Invoice date: ' + today);
  if (!Object.hasOwn(parsed, 'due')) filled.push('Due date: ' + today);
  return paymentDefaults(filled.join('\n'));
}

function billDate(value) {
  const text = String(value || '').trim();
  let parts = text.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (parts) parts = parts.slice(1).map(Number);
  else {
    const dayFirst = text.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
    if (!dayFirst) return '';
    parts = [Number(dayFirst[3]), Number(dayFirst[2]), Number(dayFirst[1])];
  }
  const [year, month, day] = parts;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (year < 1900 || year > 2200 || date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return '';
  return year + '-' + String(month).padStart(2, '0') + '-' + String(day).padStart(2, '0');
}

function vendorDefaults(review, raw, image = false) {
  const parsed = parse(review, true, true);
  const rows = String(raw || '').split(/\r?\n/);
  const dateToken = '(\\d{4}[-/]\\d{1,2}[-/]\\d{1,2}|\\d{1,2}[/-]\\d{1,2}[/-]\\d{4})';
  const dateMatch = rows.map(line => line.match(new RegExp('\\b(?:Invoice\\s*date|Bill\\s*date|Date)\\s*:?\\s*' + dateToken, 'i')))
    .find(match => match && !/\b(?:due|payment|paid)\s*date/i.test(match.input.slice(0, match.index + match[0].length)));
  const date = billDate(parsed.date) || billDate(dateMatch?.[1]) || localToday();
  const totals = [...new Set(rows.filter(line => !/\bsub\s*total\b/i.test(line)).flatMap(line => {
    const match = line.match(/(?:^|\s)(?:Grand\s+)?Total\s*:?\s*(?:(?:MVR|USD|Rf|\$)\s*)?([\d,]+(?:\.\d{1,2})?)\s*$/i);
    return match && money(match[1]) ? [money(match[1])] : [];
  }))];
  const total = money(parsed.total) || (totals.length === 1 ? totals[0] : '');
  const reference = parsed.reference || rows.map(line => line.match(/\b(?:invoice|bill)\s*(?:no\.?|number|#)\s*:?\s*(\S+)/i)?.[1]).find(Boolean) || '';
  const supplier = rows.map(line => line.match(/^\s*(?:supplier|vendor)(?:\s*:\s*|\s+)(.+)$/i)?.[1]).find(Boolean);
  const partner = (supplier || (image ? '' : parsed.partner_name || '')).replace(/\s+(?:Invoice\s*date|Bill\s*date|Date)\s*:.*$/i, '').trim();
  const items = parsed.lines.length ? parsed.lines : [{}];
  const explicitAccount = rows.some(line => /^\s*Account\s*:\s*[\w.-]*\d/i.test(line));
  const filled = [
    'Vendor: ' + partner,
    'Reference: ' + reference,
    'Invoice date: ' + date,
    'Due date: ' + (billDate(parsed.due) || localToday()),
    'Currency: MVR',
    'Journal: ' + (parsed.journal || 'Purchases'),
    'Total: ' + total,
    '',
    ...items.flatMap(item => [
      'Product: ' + (item.name || ''),
      'Description: ' + (item.description || ''),
      'Quantity: ' + (item.quantity || '1'),
      'Unit price: ' + (item.price || (items.length === 1 && (!item.quantity || Number(item.quantity) === 1) ? total : '')),
      'Account: ' + ((!image || explicitAccount) && item.account ? item.account : '600000 - Expenses'),
      'Taxes: ' + (item.taxes || 'None'),
      '',
    ]),
    'Payment journal: ' + (parsed.payment_journal || ''),
    'Payment method: ' + (parsed.method || ''),
    'Payment date: ' + (!parsed.payment_date || parsed.payment_date === parsed.date || /^invoice[_ ]date$/i.test(parsed.payment_date) ? date : billDate(parsed.payment_date) || parsed.payment_date),
    'Payment amount: ' + (!parsed.amount || /^invoice[_ ]amount$/i.test(parsed.amount) ? total : parsed.amount),
  ].join('\n');
  return paymentDefaults(filled);
}

module.exports = { vendorDefaults, billDate, fillVendorBlanks };
