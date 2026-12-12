import React from 'react';

function DetailGroup({ title, fields }) {
  return (
    <section className="space-y-2">
      <h4 className="border-b pb-2 text-xs font-semibold">{title}</h4>

      {fields.map(([label, value]) => (
        <div key={label} className="flex items-start justify-between gap-3">
          <span className="text-xs text-muted-foreground">{label}</span>

          <span className="max-w-[60%] break-words text-right text-xs font-medium">
            {value ?? '—'}
          </span>
        </div>
      ))}
    </section>
  );
}

export default function CustomerOverview({ customer }) {
  return (
    <div className="space-y-5">
      <DetailGroup
        title="General information"
        fields={[
          ['Reference', customer.customer_number],
          ['Type', customer.customer_type],
          ['Legal name', customer.legal_name],
          ['Registration number', customer.registration_number],
          ['Identity number', customer.identity_number],
          ['TIN', customer.tin],
        ]}
      />

      <DetailGroup
        title="Contact information"
        fields={[
          ['Email', customer.email],
          ['Phone', customer.phone],
          ['Mobile', customer.mobile],
          ['Website', customer.website],
        ]}
      />

      <DetailGroup
        title="Address"
        fields={[
          ['Address line 1', customer.address_line_1],
          ['Address line 2', customer.address_line_2],
          ['Island', customer.island],
          ['Atoll', customer.atoll],
          ['Country', customer.country],
          ['Postal code', customer.postal_code],
        ]}
      />

      <DetailGroup
        title="Accounting preferences"
        fields={[
          ['Currency', customer.currency],
          ['Payment terms', `${customer.payment_terms_days} days`],
          [
            'Credit limit',
            new Intl.NumberFormat('en', {
              style: 'currency',
              currency: customer.currency,
            }).format(customer.credit_limit_minor / 100),
          ],
        ]}
      />

      {customer.notes && (
        <section className="space-y-2">
          <h4 className="border-b pb-2 text-xs font-semibold">Internal notes</h4>

          <p className="whitespace-pre-wrap break-words text-xs">{customer.notes}</p>
        </section>
      )}
    </div>
  );
}
