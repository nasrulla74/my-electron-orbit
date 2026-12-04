function validateDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new Error('Enter a valid accounting date.');
  }

  const date = new Date(`${value}T00:00:00Z`);

  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new Error('Invalid accounting date.');
  }

  return value;
}

function validatePeriod(input) {
  const dateFrom = validateDate(input.date_from);
  const dateTo = validateDate(input.date_to);

  if (dateFrom > dateTo) {
    throw new Error('Start date cannot be later than the end date.');
  }

  return {
    date_from: dateFrom,
    date_to: dateTo,
  };
}

function validatePagination(input) {
  const limit = Number(input.limit ?? 50);
  const afterId = Number(input.after_id ?? 0);

  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
    throw new Error('Invalid page size.');
  }

  if (!Number.isSafeInteger(afterId) || afterId < 0) {
    throw new Error('Invalid pagination cursor.');
  }

  return {
    limit,
    after_id: afterId,
  };
}

module.exports = {
  validateDate,
  validatePeriod,
  validatePagination,
};
