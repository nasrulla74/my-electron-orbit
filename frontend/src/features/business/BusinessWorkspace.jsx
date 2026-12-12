import CompanySettings from './settings/CompanySettings.jsx';
import React, { useState } from 'react';
import {
  LayoutDashboard,
  UsersRound,
  ShoppingCart,
  ReceiptText,
  Wallet,
  Landmark,
  ArrowLeftRight,
  Package,
  CalendarClock,
  BookOpen,
  ChartNoAxesCombined,
  Settings,
} from 'lucide-react';

import { PageHeader } from '@/components/common/page-header';
import { Button } from '@/components/ui/button';
import { companyConfig } from './company-config';
import CustomersPage from './customers/CustomersPage.jsx';
import ServicesPage from './services/ServicesPage.jsx';
import SalesPage from './sales/SalesPage.jsx';
import InvoicesPage from './invoices/InvoicesPage.jsx';

const sections = [
  { name: 'Dashboard', icon: LayoutDashboard },
  { name: 'Customers', icon: UsersRound },
  { name: 'Sales', icon: ShoppingCart },
  { name: 'Invoices', icon: ReceiptText },
  { name: 'Payments', icon: Wallet },
  { name: 'Banking', icon: Landmark },
  { name: 'Reconciliation', icon: ArrowLeftRight },
  { name: 'Services', icon: Package },
  { name: 'Subscriptions', icon: CalendarClock },
  { name: 'Accounting', icon: BookOpen },
  { name: 'Reports', icon: ChartNoAxesCombined },
  { name: 'Settings', icon: Settings },
];

export default function BusinessWorkspace() {
  const [activeSection, setActiveSection] = useState('Dashboard');

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <PageHeader title={companyConfig.displayName} description={companyConfig.name} />

      <div className="flex flex-wrap gap-1 border-b pb-2">
        {sections.map(({ name, icon: Icon }) => (
          <Button
            key={name}
            size="sm"
            variant={activeSection === name ? 'secondary' : 'ghost'}
            onClick={() => setActiveSection(name)}
            title={name}
          >
            <Icon size={15} />
            {name}
          </Button>
        ))}
      </div>

      {activeSection === 'Settings' ? (
        <CompanySettings />
      ) : activeSection === 'Customers' ? (
        <CustomersPage />
      ) : activeSection === 'Services' ? (
        <ServicesPage />
      ) : activeSection === 'Sales' ? (
        <SalesPage />
      ) : activeSection === 'Invoices' ? (
        <InvoicesPage />
      ) : (
        <section className="rounded-md border bg-card p-4">
          <h2 className="text-sm font-semibold">{activeSection}</h2>

          <p className="mt-1 text-xs text-muted-foreground">This section is under development.</p>
        </section>
      )}
    </div>
  );
}
