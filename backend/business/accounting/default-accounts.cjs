const defaultAccounts = [
  ['101000', 'Cash on Hand', 'cash', 0],
  ['101100', 'Bank of Maldives - MVR', 'bank', 1],
  ['101200', 'Bank of Maldives - USD', 'bank', 1],

  ['110000', 'Accounts Receivable', 'receivable', 1],
  ['110100', 'Other Receivables', 'asset', 1],
  ['120000', 'Prepayments', 'asset', 0],
  ['130000', 'Security Deposits', 'asset', 0],
  ['150000', 'Fixed Assets', 'asset', 0],

  ['200000', 'Accounts Payable', 'payable', 1],
  ['210000', 'Customer Advances', 'liability', 1],
  ['220000', 'GST Payable', 'tax_payable', 0],
  ['230000', 'Other Liabilities', 'liability', 0],

  ['300000', 'Share Capital', 'equity', 0],
  ['310000', 'Retained Earnings', 'equity', 0],

  ['400000', 'General Sales Revenue', 'income', 0],
  ['410000', 'Accounting Services Income', 'income', 0],
  ['420000', 'Shared Accommodation Income', 'income', 0],
  ['430000', 'IT Services Income', 'income', 0],
  ['440000', 'Other Service Income', 'income', 0],

  ['500000', 'General Expenses', 'expense', 0],
  ['510000', 'Salary Expenses', 'expense', 0],
  ['520000', 'Rent Expenses', 'expense', 0],
  ['530000', 'Utilities Expenses', 'expense', 0],
  ['540000', 'Bank Charges', 'expense', 0],
  ['550000', 'Software Subscriptions', 'expense', 0],
];

module.exports = {
  defaultAccounts,
};
