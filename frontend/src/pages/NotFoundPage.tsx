import { ArrowLeft } from 'lucide-react';
import { Link } from 'react-router-dom';
import { getButtonClasses } from '../components/ui/Button';
import { Card } from '../components/ui/Card';

/**
 * Fallback page rendered for unmatched routes.
 */
export function NotFoundPage() {
  return (
    <Card as="section" className="mx-auto my-auto w-full max-w-md text-center">
      <p className="text-sm font-semibold text-slate-500">404</p>
      <h1 className="mt-2 text-2xl font-bold tracking-tight text-slate-900">Page not found</h1>
      <p className="mt-2 text-sm text-slate-600">
        The requested route does not exist yet in this application.
      </p>
      <Link to="/" className={getButtonClasses({ className: 'mt-6' })}>
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        Back to Home
      </Link>
    </Card>
  );
}
