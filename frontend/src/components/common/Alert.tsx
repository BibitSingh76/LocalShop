import { AlertCircle, AlertTriangle, CheckCircle2, Info, X, type LucideIcon } from 'lucide-react';
import type { HTMLAttributes, ReactNode } from 'react';

export type AlertVariant = 'info' | 'success' | 'warning' | 'error';

interface AlertProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
  variant?: AlertVariant;
  onDismiss?: () => void;
  dismissLabel?: string;
}

interface AlertStyleConfig {
  container: string;
  iconColor: string;
  dismissButton: string;
  Icon: LucideIcon;
}

const ALERT_STYLES: Record<AlertVariant, AlertStyleConfig> = {
  info: {
    container: 'border-sky-200 bg-sky-50 text-sky-900',
    iconColor: 'text-sky-700',
    dismissButton: 'text-sky-800 hover:bg-sky-100 focus-visible:ring-sky-700',
    Icon: Info,
  },
  success: {
    container: 'border-emerald-200 bg-emerald-50 text-emerald-800',
    iconColor: 'text-emerald-700',
    dismissButton: 'text-emerald-800 hover:bg-emerald-100 focus-visible:ring-emerald-700',
    Icon: CheckCircle2,
  },
  warning: {
    container: 'border-amber-200 bg-amber-50 text-amber-900',
    iconColor: 'text-amber-700',
    dismissButton: 'text-amber-800 hover:bg-amber-100 focus-visible:ring-amber-700',
    Icon: AlertTriangle,
  },
  error: {
    container: 'border-red-200 bg-red-50 text-red-700',
    iconColor: 'text-red-600',
    dismissButton: 'text-red-700 hover:bg-red-100 focus-visible:ring-red-700',
    Icon: AlertCircle,
  },
};

/**
 * Reusable accessible inline alert banner supporting optional dismissal.
 */
export function Alert({
  children,
  variant = 'info',
  onDismiss,
  dismissLabel = 'Dismiss alert',
  className = '',
  role,
  ...props
}: AlertProps) {
  const { container, iconColor, dismissButton, Icon } = ALERT_STYLES[variant];
  const resolvedRole = role ?? (variant === 'error' || variant === 'warning' ? 'alert' : 'status');
  const livePoliteness = resolvedRole === 'status' ? 'polite' : undefined;

  return (
    <div
      role={resolvedRole}
      aria-live={livePoliteness}
      className={`flex items-start justify-between gap-3 rounded-xl border px-4 py-3 text-xs leading-relaxed ${container} ${className}`.trim()}
      {...props}
    >
      <div className="flex items-start gap-2.5">
        <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${iconColor}`} aria-hidden="true" />
        <div>{children}</div>
      </div>

      {onDismiss && (
        <button
          type="button"
          aria-label={dismissLabel}
          onClick={onDismiss}
          className={`shrink-0 rounded p-1 transition-colors focus-visible:outline-none focus-visible:ring-2 ${dismissButton}`}
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
