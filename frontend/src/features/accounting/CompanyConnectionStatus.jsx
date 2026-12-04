import React, { useEffect, useState } from 'react';

import { RefreshCw, Database } from 'lucide-react';

import { IconButton } from '@/components/common/icon-button';
import { StatusIndicator } from '@/components/common/status-indicator';

export default function CompanyConnectionStatus({ company }) {
  const [context, setContext] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let active = true;

    setContext(null);
    setLoading(true);
    setError('');

    async function verify() {
      try {
        const result = await window.orbit.accounting.getContext({
          connection_id: company.connection_id,
          company_id: company.company_id,
        });

        if (result.error) {
          throw new Error(result.error);
        }

        if (active) {
          setContext(result.data);
        }
      } catch (err) {
        if (active) {
          setError(err.message);
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    void verify();

    return () => {
      active = false;
    };
  }, [company.connection_id, company.connection_revision, company.company_id, revision]);

  return (
    <section className="rounded-md border border-border bg-card">
      <div className="flex items-center justify-between border-b border-border px-3 py-2">
        <div className="flex items-center gap-2">
          <Database size={15} className="text-muted-foreground" />

          <h3 className="text-xs font-medium">Accounting connection</h3>
        </div>

        <IconButton
          icon={RefreshCw}
          label="Verify connection"
          disabled={loading}
          onClick={() => setRevision((value) => value + 1)}
        />
      </div>

      <div className="space-y-2 p-3 text-xs">
        {loading ? (
          <StatusIndicator label="Verifying Odoo connection..." tone="info" />
        ) : error ? (
          <>
            <StatusIndicator label="Verification required" tone="warning" />

            <p className="text-muted-foreground">{error}</p>
          </>
        ) : context ? (
          <>
            <StatusIndicator label="Company access verified" tone="success" />

            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <div>
                <div className="text-muted-foreground">Company</div>

                <div className="mt-1 font-medium">{context.company_name}</div>
              </div>

              <div>
                <div className="text-muted-foreground">Odoo version</div>

                <div className="mt-1 font-medium">{context.odoo_version}</div>
              </div>

              <div>
                <div className="text-muted-foreground">Base currency</div>

                <div className="mt-1 font-medium">{context.currency_name || 'Unavailable'}</div>
              </div>

              <div>
                <div className="text-muted-foreground">Access mode</div>

                <div className="mt-1 font-medium">Read-only</div>
              </div>
            </div>
          </>
        ) : null}
      </div>
    </section>
  );
}
