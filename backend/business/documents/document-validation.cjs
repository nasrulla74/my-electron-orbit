const documentCategories = Object.freeze([
  'registration',
  'tax',
  'agreement',
  'identification',
  'licence',
  'banking',
  'other',
]);

function optionalText(value, maxLength = 250) {
  const text = String(value ?? '').trim();

  if (text.length > maxLength) {
    throw new Error(`Text must not exceed ${maxLength} characters.`);
  }

  return text || null;
}

function optionalDate(value, label) {
  if (!value) return null;

  const date = String(value).trim();

  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new Error(`Invalid ${label}. Use YYYY-MM-DD.`);
  }

  const parsed = new Date(`${date}T00:00:00Z`);

  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
    throw new Error(`Invalid ${label}.`);
  }

  return date;
}

function validateDocument(input = {}) {
  const title = optionalText(input.title, 200);

  if (!title) {
    throw new Error('Document title is required.');
  }

  const category = input.category || 'other';

  if (!documentCategories.includes(category)) {
    throw new Error('Invalid document category.');
  }

  const issueDate = optionalDate(input.issue_date, 'issue date');

  const expiryDate = optionalDate(input.expiry_date, 'expiry date');

  if (issueDate && expiryDate && expiryDate < issueDate) {
    throw new Error('Expiry date cannot be earlier than issue date.');
  }

  return {
    title,
    category,
    reference_number: optionalText(input.reference_number),
    issuing_authority: optionalText(input.issuing_authority),
    issue_date: issueDate,
    expiry_date: expiryDate,
    notes: optionalText(input.notes, 10000),
  };
}

module.exports = {
  documentCategories,
  optionalDate,
  validateDocument,
};
