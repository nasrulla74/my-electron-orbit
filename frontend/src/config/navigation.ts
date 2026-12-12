import {
  LayoutDashboard,
  MessageSquare,
  History,
  Hash,
  Library,
  UsersRound,
  ReceiptText,
  Server,
  Code2,
  CalendarClock,
  LayoutTemplate,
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
      { name: 'Channels & hashtags', icon: Hash },
    ],
  },
  {
    label: 'Personal',
    items: [{ name: 'Family Records', icon: UsersRound }],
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
      { name: 'UI Preview', icon: LayoutTemplate },
    ],
  },
];
