import type { HTMLAttributes, ReactNode } from 'react';

export type CardPadding = 'none' | 'sm' | 'md' | 'lg';
export type CardElement = 'div' | 'section' | 'article';

interface CardProps extends HTMLAttributes<HTMLElement> {
  children: ReactNode;
  as?: CardElement;
  padding?: CardPadding;
}

const PADDING_CLASSES: Record<CardPadding, string> = {
  none: '',
  sm: 'p-4 sm:p-6',
  md: 'p-6 sm:p-8',
  lg: 'p-6 sm:p-10',
};

/**
 * Reusable light-theme card surface container with consistent border and elevation.
 */
export function Card({
  children,
  as: Component = 'div',
  padding = 'md',
  className = '',
  ...props
}: CardProps) {
  return (
    <Component
      className={`rounded-2xl border border-slate-200 bg-white shadow-sm ${PADDING_CLASSES[padding]} ${className}`.trim()}
      {...props}
    >
      {children}
    </Component>
  );
}
