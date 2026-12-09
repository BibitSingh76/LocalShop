import { useId, type InputHTMLAttributes, type ReactNode } from 'react';

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  hint?: string;
  error?: string;
  leadingIcon?: ReactNode;
  containerClassName?: string;
}

/**
 * Accessible form input primitive with label, hint, error state, and optional leading icon.
 */
export function Input({
  label,
  hint,
  error,
  leadingIcon,
  id,
  containerClassName = '',
  className = '',
  ...props
}: InputProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const errorId = `${inputId}-error`;
  const hintId = `${inputId}-hint`;
  const describedBy = error ? errorId : hint ? hintId : undefined;

  const baseInputClasses =
    'block w-full rounded-lg border bg-white py-2.5 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 disabled:bg-slate-100 disabled:text-slate-500';
  const stateClasses = error
    ? 'border-red-300 focus:border-red-600 focus:ring-red-600/15'
    : 'border-slate-300 focus:border-slate-900 focus:ring-slate-900/15';
  const paddingLeftClass = leadingIcon ? 'pl-9' : 'pl-3';

  return (
    <div className={containerClassName}>
      <label htmlFor={inputId} className="block text-sm font-medium text-slate-800">
        {label}
      </label>
      <div className="relative mt-1.5">
        {leadingIcon && (
          <span
            className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          >
            {leadingIcon}
          </span>
        )}
        <input
          id={inputId}
          aria-invalid={Boolean(error)}
          aria-describedby={describedBy}
          className={`${baseInputClasses} ${stateClasses} ${paddingLeftClass} ${className}`.trim()}
          {...props}
        />
      </div>
      {error ? (
        <p id={errorId} className="mt-1.5 text-xs text-red-600">
          {error}
        </p>
      ) : (
        hint && (
          <p id={hintId} className="mt-1.5 text-xs text-slate-500">
            {hint}
          </p>
        )
      )}
    </div>
  );
}
