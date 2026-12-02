export const DEFAULT_PROMPT = `Extract accounting document information from the supplied source.

Follow the configured output format exactly.

Rules:
- Do not invent missing information.
- Leave unavailable values blank.
- Use YYYY-MM-DD for dates.
- Use numeric quantities and amounts.
- Repeat the Product block for each invoice line.
- Return only the requested fields.
- Do not include Markdown formatting.`;

export function defaultOutputFormat(kind) {
  return `${kind === 'in_invoice' ? 'Vendor' : 'Customer'}:
Reference:
Invoice date:
Due date:
Currency:
Journal:
Total:

Product:
Description:
Quantity:
Unit price:
Account:
Taxes:

Payment journal:
Payment method:
Payment date:
Payment amount:`;
}

export function emptyWorkflow() {
  return {
    name: '',
    description: '',
    connection_id: '',
    company_id: '',
    journal_id: '',
    document_type: 'in_invoice',
    ai_provider: '',
    ai_model: '',
    prompt: DEFAULT_PROMPT,
    output_format: defaultOutputFormat('in_invoice'),
  };
}
