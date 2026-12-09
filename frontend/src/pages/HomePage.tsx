import {
  CheckCircle2,
  Layers,
  Route as RouteIcon,
  ShieldCheck,
  type LucideIcon,
} from 'lucide-react';
import { Badge } from '../components/ui/Badge';
import { useApp } from '../hooks/useApp';

interface StackItem {
  label: string;
  detail: string;
  icon: LucideIcon;
}

const FOUNDATION_ITEMS: StackItem[] = [
  {
    label: 'Routing Ready',
    detail: 'React Router configured with layout and fallback routes.',
    icon: RouteIcon,
  },
  {
    label: 'API Client Ready',
    detail: 'Axios instance and typed error normalization configured.',
    icon: ShieldCheck,
  },
  {
    label: 'State & Styling Ready',
    detail: 'React Context API and Tailwind CSS v4 active.',
    icon: Layers,
  },
];

/**
 * Initial LocalShop welcome view confirming the frontend foundation is running.
 */
export function HomePage() {
  const { appName, apiBaseUrl, isReady } = useApp();

  return (
    <section className="mx-auto my-auto w-full max-w-3xl">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-10">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Badge variant="success">
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
            {isReady ? 'Frontend application is running' : 'Initializing'}
          </Badge>
          <Badge>Initial Setup</Badge>
        </div>

        <h1 className="mt-6 text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
          {appName}
        </h1>
        <p className="mt-3 text-base leading-relaxed text-slate-600">
          The {appName} frontend application is running. Core routing, styling, API client, and
          context foundations are initialized and ready for feature development.
        </p>

        <div className="mt-6 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600">
          <span className="font-semibold text-slate-800">Configured API Base URL: </span>
          <code className="break-all font-mono text-slate-700">{apiBaseUrl}</code>
        </div>

        <ul className="mt-8 grid gap-4 sm:grid-cols-3">
          {FOUNDATION_ITEMS.map(({ label, detail, icon: Icon }) => (
            <li
              key={label}
              className="rounded-xl border border-slate-200 bg-slate-50/70 p-4"
            >
              <Icon className="h-5 w-5 text-slate-700" aria-hidden="true" />
              <h2 className="mt-3 text-sm font-semibold text-slate-900">{label}</h2>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">{detail}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
