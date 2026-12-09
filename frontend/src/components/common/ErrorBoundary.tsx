import { AlertTriangle, Home, RotateCcw } from 'lucide-react';
import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Button, getButtonClasses } from '../ui/Button';
import { Card } from '../ui/Card';

interface ErrorBoundaryProps {
  children: ReactNode;
  fallback?: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

/**
 * Class-based React Error Boundary catching unexpected render errors
 * without exposing technical details to users.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  public override state: ErrorBoundaryState = {
    hasError: false,
  };

  public static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  public override componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    if (import.meta.env.DEV) {
      console.error('Uncaught UI render error:', error, errorInfo);
    }
  }

  private handleReset = (): void => {
    this.setState({ hasError: false });
  };

  public override render(): ReactNode {
    if (this.state.hasError) {
      if (this.props.fallback) {
        return this.props.fallback;
      }

      return (
        <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-12 text-slate-900">
          <Card as="section" role="alert" className="w-full max-w-md text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-red-50 text-red-600">
              <AlertTriangle className="h-6 w-6" aria-hidden="true" />
            </div>
            <h1 className="mt-4 text-2xl font-bold tracking-tight text-slate-900">
              Something went wrong
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              An unexpected display error occurred. Please try again or return to the home page.
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <Button type="button" onClick={this.handleReset}>
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                Try again
              </Button>
              <a href="/" className={getButtonClasses({ variant: 'secondary' })}>
                <Home className="h-4 w-4" aria-hidden="true" />
                Go to Home
              </a>
            </div>
          </Card>
        </div>
      );
    }

    return this.props.children;
  }
}
