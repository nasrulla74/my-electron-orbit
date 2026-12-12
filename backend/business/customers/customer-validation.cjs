function validateCustomer(input = {}) {
  function optional(value, maxLength = 250) {
    return (
      String(value ?? '')
        .trim()
        .slice(0, maxLength) || null
    );
  }

  function integer(value, label, max) {
    const number = Number(value ?? 0);

    if (!Number.isSafeInteger(number) || number < 0 || number > max) {
      throw new Error(`Invalid ${label}.`);
    }

    return number;
  }

  const name = optional(input.name, 200);

  if (!name) {
    throw new Error('Customer name is required.');
  }

  const customerType = input.customer_type || 'company';

  if (!['company', 'individual'].includes(customerType)) {
    throw new Error('Invalid customer type.');
  }

  const currency = input.currency || 'MVR';

  if (!['MVR', 'USD'].includes(currency)) {
    throw new Error('Invalid currency.');
  }

  const email = optional(input.email);

  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('Invalid email address.');
  }

  return {
    customer_type: customerType,
    name,
    legal_name: optional(input.legal_name),
    registration_number: optional(input.registration_number),
    tin: optional(input.tin),
    identity_number: optional(input.identity_number),

    email,
    phone: optional(input.phone),
    mobile: optional(input.mobile),
    website: optional(input.website),

    address_line_1: optional(input.address_line_1),
    address_line_2: optional(input.address_line_2),
    island: optional(input.island),
    atoll: optional(input.atoll),
    country: optional(input.country) || 'Maldives',
    postal_code: optional(input.postal_code),

    currency,

    payment_terms_days: integer(input.payment_terms_days, 'payment terms', 3650),

    credit_limit_minor: integer(input.credit_limit_minor, 'credit limit', Number.MAX_SAFE_INTEGER),

    notes: optional(input.notes, 10000),
  };
}

module.exports = {
  validateCustomer,
};
