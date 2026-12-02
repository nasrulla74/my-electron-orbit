import type { ComponentProps } from 'react';
import type { LucideIcon } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

import { cn } from '@/lib/utils';

type IconButtonProps = Omit<ComponentProps<typeof Button>, 'children' | 'size'> & {
  icon: LucideIcon;
  label: string;
};

export function IconButton({
  icon: Icon,
  label,
  variant = 'ghost',
  className,
  ...props
}: IconButtonProps) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            {...props}
            type="button"
            variant={variant}
            size="icon"
            aria-label={label}
            className={cn('size-7 shrink-0 rounded-sm', className)}
          >
            <Icon className="size-3.5" />
          </Button>
        }
      />

      <TooltipContent side="bottom">{label}</TooltipContent>
    </Tooltip>
  );
}
