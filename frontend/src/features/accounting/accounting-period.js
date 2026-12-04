function formatDate(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');

  return `${year}-${month}-${day}`;
}

export function getAccountingPeriod(preset = 'this-year', now = new Date()) {
  const year = now.getFullYear();
  const month = now.getMonth();

  switch (preset) {
    case 'this-month':
      return {
        preset,
        date_from: formatDate(new Date(year, month, 1)),
        date_to: formatDate(new Date(year, month + 1, 0)),
      };

    case 'last-month':
      return {
        preset,
        date_from: formatDate(new Date(year, month - 1, 1)),
        date_to: formatDate(new Date(year, month, 0)),
      };

    case 'this-quarter': {
      const startMonth = Math.floor(month / 3) * 3;

      return {
        preset,
        date_from: formatDate(new Date(year, startMonth, 1)),
        date_to: formatDate(new Date(year, startMonth + 3, 0)),
      };
    }

    case 'last-year':
      return {
        preset,
        date_from: `${year - 1}-01-01`,
        date_to: `${year - 1}-12-31`,
      };

    case 'year-to-date':
      return {
        preset,
        date_from: `${year}-01-01`,
        date_to: formatDate(now),
      };

    default:
      return {
        preset: 'this-year',
        date_from: `${year}-01-01`,
        date_to: `${year}-12-31`,
      };
  }
}

function isValidDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const date = new Date(`${value}T00:00:00Z`);

  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function isValidAccountingPeriod(period) {
  return (
    Boolean(period) &&
    isValidDate(period.date_from) &&
    isValidDate(period.date_to) &&
    period.date_from <= period.date_to
  );
}

export const accountingPeriodOptions = [
  { id: 'this-month', label: 'This Month' },
  { id: 'last-month', label: 'Last Month' },
  { id: 'this-quarter', label: 'This Quarter' },
  { id: 'year-to-date', label: 'Year to Date' },
  { id: 'this-year', label: 'This Calendar Year' },
  { id: 'last-year', label: 'Last Calendar Year' },
  { id: 'custom', label: 'Custom Period' },
];
