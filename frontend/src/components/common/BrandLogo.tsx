import { Store } from 'lucide-react';
import { Link } from 'react-router-dom';

interface BrandLogoProps {
  to?: string;
  className?: string;
}

/**
 * Text-based LocalShop brand mark with icon.
 */
export function BrandLogo({ to = '/', className = '' }: BrandLogoProps) {
  return (
    <Link
      to={to}
      aria-label="LocalShop home"
      className={`inline-flex items-center gap-2.5 rounded-lg text-slate-900 transition-opacity hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2 ${className}`.trim()}
    >
      <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-900 text-white">
        <Store className="h-5 w-5" aria-hidden="true" />
      </span>
      <span className="text-lg font-bold tracking-tight">LocalShop</span>
    </Link>
  );
}
