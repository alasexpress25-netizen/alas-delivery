import { cn } from '@/lib/utils';
import { Slot } from '@radix-ui/react-slot';
import { cva } from 'class-variance-authority';
import React from 'react';

const buttonVariants = cva(
	'inline-flex items-center justify-center rounded-xl text-sm font-semibold whitespace-nowrap ring-offset-background transition-[transform,box-shadow,background-color,color,border-color,filter] duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 select-none',
	{
		variants: {
			variant: {
				default:
          'bg-primary text-primary-foreground shadow-[inset_0_1px_0_rgba(255,255,255,0.32),0_3px_0_rgba(15,23,42,0.26),0_8px_18px_-6px_rgba(15,23,42,0.32)] hover:brightness-105 hover:-translate-y-[1px] active:translate-y-[2px] active:shadow-[inset_0_1px_0_rgba(255,255,255,0.2),0_1px_0_rgba(15,23,42,0.24)]',
				destructive:
          'bg-destructive text-destructive-foreground shadow-[inset_0_1px_0_rgba(255,255,255,0.28),0_3px_0_#991b1b,0_8px_16px_-6px_rgba(220,38,38,0.4)] hover:brightness-105 hover:-translate-y-[1px] active:translate-y-[2px] active:shadow-[inset_0_1px_0_rgba(255,255,255,0.2),0_1px_0_#991b1b]',
				outline:
          'border border-slate-200/90 bg-white text-slate-700 shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_2px_0_#e2e8f0,0_4px_10px_-4px_rgba(15,23,42,0.08)] hover:bg-slate-50 hover:text-slate-900 hover:-translate-y-[0.5px] active:translate-y-[1.5px] active:shadow-[0_1px_0_#e2e8f0]',
				secondary:
          'bg-secondary text-secondary-foreground shadow-[inset_0_1px_0_rgba(255,255,255,0.75),0_2px_0_#cbd5e1] hover:bg-secondary/85 hover:-translate-y-[0.5px] active:translate-y-[1.5px] active:shadow-none',
				ghost: 'hover:bg-accent hover:text-accent-foreground active:scale-[0.97]',
				link: 'text-primary underline-offset-4 hover:underline',
			},
			size: {
				default: 'h-10 px-4 py-2',
				sm: 'h-9 rounded-lg px-3',
				lg: 'h-11 rounded-xl px-8',
				icon: 'h-10 w-10',
			},
		},
		defaultVariants: {
			variant: 'default',
			size: 'default',
		},
	},
);

const Button = React.forwardRef(({ className, variant, size, asChild = false, ...props }, ref) => {
	const Comp = asChild ? Slot : 'button';
	return (
		<Comp
			className={cn(buttonVariants({ variant, size, className }))}
			ref={ref}
			{...props}
		/>
	);
});
Button.displayName = 'Button';

export { Button, buttonVariants };