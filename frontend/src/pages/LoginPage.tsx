import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { OtpLoginForm } from '../components/auth/OtpLoginForm';
import { LoadingState } from '../components/common/LoadingState';
import { Card } from '../components/ui/Card';
import { useAuth } from '../hooks/useAuth';

interface LocationFromState {
  from?: {
    pathname?: string;
    search?: string;
    hash?: string;
  };
}

function resolveSafeRedirectPath(state: unknown): string {
  if (typeof state !== 'object' || state === null) {
    return '/';
  }

  const from = (state as LocationFromState).from;
  const pathname = from?.pathname;

  if (
    typeof pathname !== 'string' ||
    !pathname.startsWith('/') ||
    pathname.startsWith('//') ||
    pathname === '/login' ||
    pathname === '/unauthorized'
  ) {
    return '/';
  }

  const search = typeof from?.search === 'string' ? from.search : '';
  const hash = typeof from?.hash === 'string' ? from.hash : '';
  return `${pathname}${search}${hash}`;
}

/**
 * Public OTP sign-in page with safe return-path redirection.
 */
export function LoginPage() {
  const { isAuthenticated, isInitializing } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const redirectTo = resolveSafeRedirectPath(location.state);

  if (isInitializing) {
    return (
      <Card as="section" className="mx-auto my-auto w-full max-w-md text-center">
        <LoadingState message="Checking your session..." />
      </Card>
    );
  }

  if (isAuthenticated) {
    return <Navigate to={redirectTo} replace />;
  }

  return (
    <section className="mx-auto my-auto w-full max-w-md">
      <OtpLoginForm
        onSuccess={() => {
          navigate(redirectTo, { replace: true });
        }}
      />
    </section>
  );
}
