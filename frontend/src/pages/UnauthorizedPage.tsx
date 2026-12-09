import { ArrowLeft, ShieldAlert } from 'lucide-react';
import { Link } from 'react-router-dom';
import { getButtonClasses } from '../components/ui/Button';
import { Card } from '../components/ui/Card';

/**
 * Fallback page rendered when an authenticated user lacks the required role permission.
 */
export function UnauthorizedPage() {
  return (
    <Card as="section" className="mx-auto my-auto w-full max-w-md text-center">
      <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-amber-50 text-amber-700">
        <ShieldAlert className="h-6 w-6" aria-hidden="true" />
      </div>
      <p className="mt-4 text-sm font-semibold text-slate-500">403</p>
      <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">Access denied</h1>
      <p className="mt-2 text-sm text-slate-600">
        You do not have permission to view this page with your current account role.
      </p>
      <Link to="/" className={getButtonClasses({ className: 'mt-6' })}>
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        Back to Home
      </Link>
    </Card>
  );
}
