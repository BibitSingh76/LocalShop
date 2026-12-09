import { LogIn, LogOut } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { isApiError } from '../../services/apiClient';
import { Alert } from '../common/Alert';
import { BrandLogo } from '../common/BrandLogo';
import { Badge } from '../ui/Badge';
import { Button, getButtonClasses } from '../ui/Button';

/**
 * Top navigation header shell displaying branding, status, and authentication controls.
 */
export function Header() {
  const { user, isAuthenticated, isInitializing, logout } = useAuth();
  const location = useLocation();
  const [isLoggingOut, setIsLoggingOut] = useState<boolean>(false);
  const [logoutError, setLogoutError] = useState<string | null>(null);

  const isLoginPage = location.pathname === '/login';

  useEffect(() => {
    if (isAuthenticated) {
      setLogoutError(null);
    }
  }, [isAuthenticated]);

  async function handleLogout(): Promise<void> {
    setLogoutError(null);
    setIsLoggingOut(true);

    try {
      await logout();
    } catch (error: unknown) {
      const detail = isApiError(error) ? error.message : 'Unexpected error during logout.';
      setLogoutError(
        `Signed out locally, but the server session could not be revoked (${detail}).`,
      );
    } finally {
      setIsLoggingOut(false);
    }
  }

  return (
    <header className="border-b border-slate-200 bg-white/90 backdrop-blur-sm">
      <div className="mx-auto flex min-h-16 max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-2 sm:px-6">
        <div className="flex items-center gap-3">
          <BrandLogo />
          <Badge variant="success" className="hidden sm:inline-flex">
            <span className="h-2 w-2 rounded-full bg-emerald-500" aria-hidden="true" />
            Frontend Online
          </Badge>
        </div>

        <nav aria-label="Account navigation" className="flex flex-wrap items-center gap-2.5">
          {!isInitializing && isAuthenticated && user && (
            <>
              <span className="text-xs font-medium text-slate-700 sm:text-sm">
                {user.name || user.mobile}
              </span>
              <Badge>{user.role}</Badge>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={isLoggingOut}
                onClick={() => {
                  void handleLogout();
                }}
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                {isLoggingOut ? 'Signing out...' : 'Logout'}
              </Button>
            </>
          )}

          {!isInitializing && !isAuthenticated && !isLoginPage && (
            <Link to="/login" className={getButtonClasses({ size: 'sm' })}>
              <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
              Sign In
            </Link>
          )}
        </nav>
      </div>

      {logoutError && (
        <div className="border-t border-amber-200 bg-amber-50">
          <div className="mx-auto max-w-5xl px-4 py-2 sm:px-6">
            <Alert
              variant="warning"
              onDismiss={() => setLogoutError(null)}
              dismissLabel="Dismiss logout notice"
              className="rounded-none border-0 bg-transparent px-0 py-0"
            >
              {logoutError}
            </Alert>
          </div>
        </div>
      )}
    </header>
  );
}
