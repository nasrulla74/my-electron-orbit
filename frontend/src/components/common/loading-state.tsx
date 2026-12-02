import { LoaderCircle } from 'lucide-react';

interface LoadingStateProps {
  message?: string;
}

export function LoadingState({ message = 'Loading...' }: LoadingStateProps) {
  return (
    <div
      role="status"
      className="flex min-h-32 items-center justify-center gap-2 p-4 text-xs text-muted-foreground"
    >
      <LoaderCircle size={16} className="animate-spin" />

      <span>{message}</span>
    </div>
  );
}
