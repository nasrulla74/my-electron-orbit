const currencies = ['MVR', 'USD'];

const billingIntervals = ['none', 'monthly', 'quarterly', 'semiannual', 'annual'];

function optionalText(value, max = 250) {
  const text = String(value ?? '').trim();

  if (text.length > max) {
    throw new Error(`Maximum length is ${max} characters.`);
  }

  return text || null;
}

function validateCategory(input = {}) {
  const name = optionalText(input.name, 150);

  if (!name) {
    throw new Error('Category name is required.');
  }

  return {
    name,
    description: optionalText(input.description, 2000),
  };
}

function validateService(input = {}) {
  const code = optionalText(input.code, 50)?.toUpperCase();
  const name = optionalText(input.name, 200);

  if (!code) {
    throw new Error('Service code is required.');
  }

  if (!name) {
    throw new Error('Service name is required.');
  }

  const itemType = input.item_type || 'service';

  if (!['service', 'product'].includes(itemType)) {
    throw new Error('Invalid item type.');
  }

  const billingType = input.billing_type || 'one_time';

  if (!['one_time', 'recurring'].includes(billingType)) {
    throw new Error('Invalid billing type.');
  }

  const billingInterval = billingType === 'one_time' ? 'none' : input.billing_interval || 'monthly';

  if (
    !billingIntervals.includes(billingInterval) ||
    (billingType === 'recurring' && billingInterval === 'none')
  ) {
    throw new Error('Invalid billing interval.');
  }

  let categoryId = null;

  if (input.category_id) {
    categoryId = Number(input.category_id);

    if (!Number.isSafeInteger(categoryId) || categoryId <= 0) {
      throw new Error('Invalid category.');
    }
  }

  return {
    category_id: categoryId,
    code,
    name,
    description: optionalText(input.description, 5000),
    item_type: itemType,
    unit_of_measure: optionalText(input.unit_of_measure, 50) || 'Unit',
    billing_type: billingType,
    billing_interval: billingInterval,
    sale_enabled: input.sale_enabled === false || input.sale_enabled === 0 ? 0 : 1,
    notes: optionalText(input.notes, 10000),
  };
}

function validatePrice(currency, value) {
  if (!currencies.includes(currency)) {
    throw new Error('Invalid currency.');
  }

  const amount = Number(value);

  if (
    value === null ||
    value === undefined ||
    value === '' ||
    !Number.isSafeInteger(amount) ||
    amount < 0
  ) {
    throw new Error('Invalid sale price.');
  }

  return amount;
}

module.exports = {
  currencies,
  billingIntervals,
  validateCategory,
  validateService,
  validatePrice,
};
