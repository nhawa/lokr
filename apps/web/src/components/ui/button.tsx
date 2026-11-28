import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';

import { cn } from '@/lib/utils';

const buttonVariants = cva(
  'inline-flex min-h-9 items-center justify-center gap-2 whitespace-nowrap rounded-md border border-transparent px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-950 focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50',
  {
    variants: {
      variant: {
        default: 'bg-neutral-950 !text-white hover:bg-neutral-800',
        secondary: 'border-neutral-200 bg-neutral-100 text-neutral-950 hover:bg-neutral-200',
        outline: 'border-neutral-300 bg-white text-neutral-950 hover:bg-neutral-100',
        ghost: 'text-neutral-950 hover:bg-neutral-100',
      },
      size: {
        default: 'h-9',
        sm: 'h-8 px-2.5 text-xs',
        lg: 'h-10 px-4',
        icon: 'size-9 p-0',
      },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  },
);

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, style, ...props }, ref) => {
    const Comp = asChild ? Slot : 'button';
    const resolvedVariant = variant ?? 'default';
    return <Comp className={cn(buttonVariants({ variant: resolvedVariant, size }), className)} ref={ref} style={resolvedVariant === 'default' ? { color: '#fff', ...style } : style} {...props} />;
  },
);
Button.displayName = 'Button';

export { Button, buttonVariants };
