import {
  LayoutDashboard,
  Building2,
  Bot,
  ReceiptText,
  Landmark,
  ShieldCheck,
  FileText,
  ClipboardCheck,
  BookOpen,
  History,
  BookMarked,
  FileSpreadsheet,
} from 'lucide-react';

export const accountingSections = [
  {
    id: 'overview',
    label: 'Overview',
    icon: LayoutDashboard,
    description: 'Company financial summary and accounting alerts.',
  },
  {
    id: 'companies',
    label: 'Companies',
    icon: Building2,
    description: 'Manage Odoo company connections and assignments.',
  },
  {
    id: 'accountant',
    label: 'Accountant',
    icon: Bot,
    description: 'Consult Appeul Accountant.',
  },
  {
    id: 'accounts',
    label: 'Accounts & Journals',
    icon: BookMarked,
    description: 'Review the company chart of accounts and accounting journals.',
  },
  {
    id: 'transactions',
    label: 'Transactions',
    icon: ReceiptText,
    description: 'Review accounting transactions and journal entries.',
  },
  {
    id: 'invoices',
    label: 'Invoices & Bills',
    icon: FileSpreadsheet,
    description: 'Review customer invoices, vendor bills, credit notes and payment status.',
  },
  {
    id: 'reconciliation',
    label: 'Reconciliation',
    icon: Landmark,
    description: 'Manage bank and ledger reconciliation.',
  },
  {
    id: 'tax-compliance',
    label: 'Tax Compliance',
    icon: ShieldCheck,
    description: 'Manage Maldives tax obligations and deadlines.',
  },
  {
    id: 'tax-returns',
    label: 'Tax Returns',
    icon: FileText,
    description: 'Prepare and review MIRA tax returns.',
  },
  {
    id: 'approvals',
    label: 'Approvals',
    icon: ClipboardCheck,
    description: 'Review proposed accounting actions.',
  },
  {
    id: 'knowledge',
    label: 'Knowledge',
    icon: BookOpen,
    description: 'Access verified accounting and tax knowledge.',
  },
  {
    id: 'activity',
    label: 'Activity',
    icon: History,
    description: 'Review accounting operations and audit history.',
  },
];
