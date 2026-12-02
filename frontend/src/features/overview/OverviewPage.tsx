import {
  UsersRound,
  ReceiptText,
  Server,
  MessageSquare,
  Library,
  CalendarClock,
  Code2,
  Settings,
  ArrowUpRight,
  Workflow,
} from 'lucide-react';

interface OverviewPageProps {
  user: {
    name: string;
  };
  onNavigate: (page: string) => void;
}

const modules = [
  {
    name: 'Family Records',
    description: 'Manage members, relationships and documents.',
    icon: UsersRound,
  },
  {
    name: 'Workflows',
    description: 'Configure and run document processing workflows.',
    icon: Workflow,
  },
  {
    name: 'Servers',
    description: 'Manage servers and Odoo instances.',
    icon: Server,
  },
  {
    name: 'Chat',
    description: 'Chat with connected AI models.',
    icon: MessageSquare,
  },
  {
    name: 'Library',
    description: 'Manage files and personal records.',
    icon: Library,
  },
  {
    name: 'Scheduled tasks',
    description: 'Manage schedules and automation.',
    icon: CalendarClock,
  },
  {
    name: 'Python workspace',
    description: 'Run and manage Python scripts.',
    icon: Code2,
  },
  {
    name: 'Profile settings',
    description: 'Manage account and AI connections.',
    icon: Settings,
  },
];

export default function OverviewPage({ user, onNavigate }: OverviewPageProps) {
  return (
    <section className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold text-foreground">Overview</h1>

        <p className="mt-1 text-xs text-muted-foreground">
          Welcome back, {user.name}. Manage your personal and business workspace.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {modules.map(({ name, description, icon: Icon }) => (
          <button
            key={name}
            type="button"
            onClick={() => onNavigate(name)}
            className="group flex min-h-24 flex-col
                            gap-2 rounded-md border border-border
                            bg-card p-3 text-left text-card-foreground
                            transition-colors hover:bg-accent"
          >
            <div className="flex items-center justify-between">
              <Icon size={18} className="text-muted-foreground" />

              <ArrowUpRight size={14} className="text-muted-foreground" />
            </div>

            <div className="text-sm font-medium">{name}</div>

            <div className="text-xs text-muted-foreground">{description}</div>
          </button>
        ))}
      </div>

      <section className="rounded-md border border-border bg-card">
        <div className="border-b border-border px-3 py-2">
          <h2 className="text-sm font-medium text-card-foreground">Workspace information</h2>
        </div>

        <div className="divide-y divide-border text-xs">
          <div className="flex justify-between px-3 py-3">
            <span className="text-muted-foreground">Application</span>
            <span className="text-card-foreground">Orbit Desktop</span>
          </div>

          <div className="flex justify-between px-3 py-3">
            <span className="text-muted-foreground">Workspace</span>
            <span className="text-card-foreground">Personal</span>
          </div>

          <div className="flex justify-between px-3 py-3">
            <span className="text-muted-foreground">Storage</span>
            <span className="text-card-foreground">Local SQLite</span>
          </div>

          <div className="flex justify-between px-3 py-3">
            <span className="text-muted-foreground">Session</span>
            <span className="flex items-center gap-2 text-card-foreground">
              <span className="size-1.5 rounded-full bg-emerald-500" />
              Active
            </span>
          </div>
        </div>
      </section>
    </section>
  );
}
