const { suggest } = require('./ocr.cjs');
const clean = value => String(value || '').trim();
const money = value => {
  const text = clean(value).replace(/^(?:MVR|USD|Rf|[$€£])\s*/i, '');
  return /^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(text) ? text.replace(/,/g, '') : '';
};

function template(raw, blankDescription = false) {
  const source = raw.split(/\r?\n/).map(clean).filter(Boolean);
  const old = suggest(source.filter(line => !/^(?:customer invoice|vendor bill|supplier invoice)$/i.test(line)).join('\n'));
  const labels = /^(?:customer invoice|vendor bill|customer|supplier|vendor|invoice lines|journal items|other info|product|account|quantity|price|unit price|taxes|amount|invoice\s*date|due\s*date|journal|untaxed amount|total|amount due|paid on|payment\s*(?:journal|method|date|amount)|paid\s*amount|amount\s*paid)\b/i;
  function value(label) {
    for (let i = 0; i < source.length; i++) {
      const match = source[i].match(label);
      if (match) return clean(match[1]) || (source[i + 1] && !labels.test(source[i + 1]) ? source[i + 1] : '');
    }
    return '';
  }
  function date(text) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
    const found = text.match(/^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s*(\d{1,2})(?:[ ,]+(\d{4}))?$/i);
    const year = found?.[3] || old.reference.match(/\/(20\d{2})\//)?.[1];
    if (!found || !year) return '';
    return year + '-' + String(['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'].indexOf(found[1].toLowerCase()) + 1).padStart(2, '0') + '-' + found[2].padStart(2, '0');
  }
  const accountText = value(/^Account\s*:?\s*(.*)$/i);
  const account = accountText.match(/^([A-Za-z0-9.-]*\d[A-Za-z0-9.-]*)\s+/)?.[1] || accountText;
  const product = value(/^Product\s*:?\s*(.*)$/i);
  const quantity = money(value(/^Quantity\s*:?\s*(.*)$/i));
  const price = money(value(/^(?:Unit\s*price|Price)\s*:?\s*(.*)$/i));
  let total = old.total || money(value(/^(?:Grand\s*total|Total)\s*:?\s*(.*)$/i));
  const untaxed = money(value(/^Untaxed\s*amount\s*:?\s*(.*)$/i));
  const taxText = value(/^(?:GST|VAT|Tax amount)\s*:?\s*(.*)$/i);
  const noTax = (total && untaxed && Number(total) === Number(untaxed)) || taxText === '0.00';
  const items = old.lines.length ? old.lines : [{ name: product, quantity: quantity || '', price: price || '' }];
  const productIndex = source.findIndex(line => line === product);
  const description = productIndex >= 0 && source[productIndex + 1] && !labels.test(source[productIndex + 1]) ? source[productIndex + 1] : product;
  return [
    'Customer: ' + old.partner_name,
    'Reference: ' + old.reference,
    'Invoice date: ' + (old.date || date(value(/^Invoice\s*date\s*:?\s*(.*)$/i))),
    'Due date: ' + date(value(/^Due\s*date\s*:?\s*(.*)$/i)),
    'Currency: ' + (/\bMVR\b|\bRf\b/i.test(raw) ? 'MVR' : /\bUSD\b|\$/i.test(raw) ? 'USD' : ''),
    'Journal: ' + value(/^Journal\s*:?\s*(.*)$/i),
    'Total: ' + total,
    '',
    ...items.flatMap(item => [
      'Product: ' + item.name,
      'Description: ' + (blankDescription ? '' : items.length === 1 ? description || item.name : item.name),
      'Quantity: ' + item.quantity,
      'Unit price: ' + item.price,
      'Account: ' + account,
      'Taxes: ' + (value(/^Taxes\s*:?\s*(.*)$/i) || (noTax ? 'none' : '')),
      '',
    ]),
    'Payment journal: ' + value(/^Payment\s*journal\s*:?\s*(.*)$/i),
    'Payment method: ' + value(/^Payment\s*method\s*:?\s*(.*)$/i),
    'Payment date: ' + (date(value(/^(?:Payment\s*date|Paid\s*on)\s*:?\s*(.*)$/i)) || value(/^(?:Payment\s*date|Paid\s*on)\s*:?\s*(.*)$/i)),
    'Payment amount: ' + (value(/^(?:Payment\s*amount|Paid\s*amount|Amount\s*paid)\s*:?\s*(.*)$/i) || 'invoice_amount'),
  ].join('\n');
}

function parse(text, requireLines = true, partial = false) {
  if (typeof text !== 'string' || text.length > 100000) throw new Error('Review text is too large.');
  const result = { lines: [] }; let current = null;
  const keys = { customer: 'partner_name', vendor: 'partner_name', supplier: 'partner_name', reference: 'reference',
    'invoice date': 'date', 'due date': 'due', currency: 'currency', journal: 'journal', total: 'total',
    'payment journal': 'payment_journal', 'payment method': 'method', 'payment date': 'payment_date', 'paid on': 'payment_date',
    'payment amount': 'amount', 'paid amount': 'amount', 'amount paid': 'amount' };
  const lineKeys = { description: 'description', quantity: 'quantity', 'unit price': 'price', account: 'account', taxes: 'taxes' };
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const match = line.match(/^\s*([^:]+):\s*(.*?)\s*$/);
    if (!match) throw new Error('Use Label: value on each review line. Check: ' + line.slice(0, 80));
    const key = match[1].trim().toLowerCase(); const value = match[2];
    if (key === 'product') { current = { name: value }; result.lines.push(current); }
    else if (lineKeys[key]) {
      if (!current) throw new Error('Put Product before line details.');
      if (Object.hasOwn(current, lineKeys[key])) throw new Error('Duplicate ' + key + ' in one product block.');
      current[lineKeys[key]] = value;
    } else if (keys[key]) {
      if (Object.hasOwn(result, keys[key])) throw new Error('Duplicate ' + key + ' label.');
      result[keys[key]] = value;
    } else throw new Error('Unknown review label: ' + match[1]);
  }
  if (!partial) {
    const needed = required(result, requireLines);
    if (needed.length) throw new Error('Fill these required values: ' + needed.join(', ') + '. Use Taxes: none for no tax.');
  }
  return result;
}

function required(data, lines = true) {
  const fields = [['partner_name', 'Customer/Vendor'], ['date', 'Invoice date'], ['total', 'Total']];
  const result = fields.filter(([key]) => !data[key]).map(([, label]) => label);
  if (lines && !data.lines.length) result.push('Product');
  if (lines) data.lines.forEach((line, index) => {
    for (const [key, label] of [['name', 'Product'], ['quantity', 'Quantity'], ['price', 'Unit price'], ['taxes', 'Taxes']]) {
      if (line[key] === undefined || line[key] === '') result.push(label + ' (line ' + (index + 1) + ')');
    }
  });
  return result;
}
function paymentDefaults(review) {
  const parsed = parse(review, true, true);
  const defaults = { 'payment journal': 'Bank', 'payment method': 'Manual Payment', 'payment date': parsed.date || '', 'payment amount': parsed.total || '' };
  const aliases = { 'paid on': 'payment date', 'paid amount': 'payment amount', 'amount paid': 'payment amount' };
  const labels = { 'payment journal': 'Payment journal', 'payment method': 'Payment method', 'payment date': 'Payment date', 'payment amount': 'Payment amount' };
  const seen = new Set(); let product = 0;
  const lines = review.trim().split(/\r?\n/).map(line => {
    const match = line.match(/^\s*([^:]+):\s*(.*?)\s*$/);
    if (!match) return line;
    const label = match[1].trim().toLowerCase(); const key = aliases[label] || label;
    if (label === 'product') {
      const item = parsed.lines[product++];
      if (!Object.hasOwn(item, 'description')) return line + '\nDescription: ';
    }
    if (!Object.hasOwn(defaults, key)) return line;
    seen.add(key);
    const useDefault = !match[2] || (key === 'payment date' && /^invoice[_ ]date$/i.test(match[2]))
      || (key === 'payment amount' && /^invoice[_ ]amount$/i.test(match[2]));
    return labels[key] + ': ' + (useDefault ? defaults[key] : match[2]);
  });
  for (const key of Object.keys(defaults)) if (!seen.has(key)) lines.push(labels[key] + ': ' + defaults[key]);
  return lines.join('\n');
}
function normalize(raw, blankDescription = false) {
  let review;
  try { parse(raw, true, true); review = raw.trim(); }
  catch (error) { if (error.message.startsWith('Duplicate ')) throw error; review = template(raw, blankDescription); }
  return paymentDefaults(review);
}
function missing(review) { return required(parse(review, true, true)); }

module.exports = { template, parse, money, normalize, missing, paymentDefaults };
