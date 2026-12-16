import React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 rounded-lg text-sm font-semibold transition-all duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C4F82A] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0D0E10] disabled:pointer-events-none disabled:opacity-45 cursor-pointer select-none',
  {
    variants: {
      variant: {
        primary: 'bg-[#C4F82A] text-[#0D0E10] hover:bg-[#d2ff4d]',
        secondary: 'bg-[#1C1F25] text-[#F4F5F7] border border-[#262A32] hover:border-[#343A46] hover:bg-[#22262E]',
        ghost: 'text-[#9CA3AF] hover:text-[#F4F5F7] hover:bg-[#1C1F25]',
        danger: 'bg-[#EF4444]/15 text-[#EF4444] border border-[#EF4444]/30 hover:bg-[#EF4444]/25',
      },
      size: {
        sm: 'h-9 px-3 text-xs',
        md: 'h-10 px-4 text-sm',
        lg: 'h-11 px-5 text-sm sm:text-base',
        icon: 'h-10 w-10',
      },
    },
    defaultVariants: {
      variant: 'primary',
      size: 'md',
    },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, ...props }, ref) => (
    <button ref={ref} className={cn(buttonVariants({ variant, size }), className)} {...props} />
  )
);
Button.displayName = 'Button';

export const Card: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({ className, ...props }) => (
  <div
    className={cn(
      'rounded-xl border border-[#262A32] bg-[#15171B] text-[#F4F5F7] transition-colors',
      className
    )}
    {...props}
  />
);

const badgeVariants = cva(
  'inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium border',
  {
    variants: {
      variant: {
        default: 'bg-[#1C1F25] text-[#9CA3AF] border-[#262A32]',
        accent: 'bg-[#C4F82A]/12 text-[#C4F82A] border-[#C4F82A]/30',
        success: 'bg-[#22C55E]/12 text-[#22C55E] border-[#22C55E]/30',
        warning: 'bg-[#F59E0B]/12 text-[#F59E0B] border-[#F59E0B]/30',
        danger: 'bg-[#EF4444]/12 text-[#EF4444] border-[#EF4444]/30',
        info: 'bg-[#38BDF8]/12 text-[#38BDF8] border-[#38BDF8]/30',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export const Badge: React.FC<BadgeProps> = ({ className, variant, ...props }) => (
  <span className={cn(badgeVariants({ variant }), className)} {...props} />
);

interface PageHeaderProps {
  eyebrow: string;
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}

export const PageHeader: React.FC<PageHeaderProps> = ({ eyebrow, title, subtitle, actions }) => (
  <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pb-1">
    <div className="min-w-0 space-y-1">
      <p className="text-xs font-semibold tracking-[0.12em] uppercase text-[#C4F82A]">
        {eyebrow}
      </p>
      <h1 className="text-2xl sm:text-[1.75rem] font-bold tracking-tight text-[#F4F5F7]">
        {title}
      </h1>
      {subtitle && <p className="text-xs sm:text-sm text-[#9CA3AF]">{subtitle}</p>}
    </div>
    {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
  </div>
);

interface EmptyStateProps {
  icon?: React.ComponentType<{ className?: string }>;
  title: string;
  description: string;
  action?: React.ReactNode;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  icon: Icon,
  title,
  description,
  action,
}) => (
  <Card className="p-8 text-center space-y-3">
    {Icon && (
      <div className="h-10 w-10 rounded-xl bg-[#1C1F25] border border-[#262A32] flex items-center justify-center mx-auto text-[#9CA3AF]">
        <Icon className="h-5 w-5" />
      </div>
    )}
    <div className="space-y-1 max-w-sm mx-auto">
      <p className="text-sm font-semibold text-[#F4F5F7]">{title}</p>
      <p className="text-xs text-[#9CA3AF] leading-relaxed">{description}</p>
    </div>
    {action && <div className="pt-1">{action}</div>}
  </Card>
);
