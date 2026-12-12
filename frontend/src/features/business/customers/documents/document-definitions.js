export const documentCategories = [
  { value: 'registration', label: 'Company registration' },
  { value: 'tax', label: 'Tax documents' },
  { value: 'agreement', label: 'Service agreements' },
  { value: 'identification', label: 'Identification' },
  { value: 'licence', label: 'Licences and permits' },
  { value: 'banking', label: 'Banking' },
  { value: 'other', label: 'Other documents' },
];

export function categoryLabel(value) {
  return documentCategories.find((category) => category.value === value)?.label || value;
}

export const documentDefaults = {
  title: '',
  category: 'other',
  reference_number: '',
  issuing_authority: '',
  issue_date: '',
  expiry_date: '',
  notes: '',
};
