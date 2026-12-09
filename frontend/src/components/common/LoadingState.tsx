import { Loader2 } from 'lucide-react';
import type { HTMLAttributes } from 'react';

interface LoadingStateProps extends HTMLAttributes<HTMLDivElement> {
  message?: string;
}

/**
 * Accessible loading indicator with an optional status message.
 */
export function LoadingState({
  message = 'Loading...',
  className = '',
  ...props
}: LoadingStateProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={`inline-flex items-center justify-center gap-2.5 text-sm text-slate-600 ${className}`.trim()}
      {...props}
    >
      <Loader2 className="h-4 w-4 animate-spin text-slate-700" aria-hidden="true" />
      <span>{message}</span>
    </div>
  );
}
