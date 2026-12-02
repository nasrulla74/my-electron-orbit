import { LayoutDashboard, Rocket, Boxes, DatabaseBackup, Layers } from 'lucide-react';

export const serverSections = [
  {
    id: 'overview',
    label: 'Server overview',
    icon: LayoutDashboard,
  },
  {
    id: 'deployments',
    label: 'Odoo deployments',
    icon: Rocket,
  },
  {
    id: 'containers',
    label: 'Container instances',
    icon: Boxes,
  },
  {
    id: 'backups',
    label: 'Local backups',
    icon: DatabaseBackup,
  },
  {
    id: 'instances',
    label: 'Odoo instances',
    icon: Layers,
  },
];
