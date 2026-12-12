import {
  LayoutDashboard,
  MessageSquare,
  History,
  Library,
  Server,
  Code2,
  CalendarClock,
  Workflow,
  Building2,
  Bot,
  Calculator,
} from 'lucide-react';

export const navigationGroups = [
  {
    label: 'Workspace',
    items: [
      { name: 'Overview', icon: LayoutDashboard },
      { name: 'Library', icon: Library },
    ],
  },
  {
    label: 'AI Studio',
    items: [
      { name: 'Chat', icon: MessageSquare },
      { name: 'Chat history', icon: History },
      { name: 'Agents', icon: Bot },
    ],
  },
  {
    label: 'Business',
    items: [
      { name: 'Appeul Business', icon: Building2 },
      { name: 'Workflows', icon: Workflow },
      { name: 'Accounting', icon: Calculator },
    ],
  },
  {
    label: 'Infrastructure',
    items: [{ name: 'Servers', icon: Server }],
  },
  {
    label: 'Tools',
    items: [
      { name: 'Python workspace', icon: Code2 },
      { name: 'Scheduled tasks', icon: CalendarClock },
    ],
  },
];
