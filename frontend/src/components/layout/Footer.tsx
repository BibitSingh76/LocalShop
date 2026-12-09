import { useApp } from '../../hooks/useApp';

/**
 * Minimal application footer displaying branding and runtime context.
 */
export function Footer() {
  const { appName } = useApp();

  return (
    <footer className="border-t border-slate-200 bg-white">
      <div className="mx-auto flex max-w-5xl flex-col items-center justify-between gap-2 px-4 py-4 text-xs text-slate-500 sm:flex-row sm:px-6">
        <span>{appName} Frontend Foundation</span>
        <span>React &bull; TypeScript &bull; Tailwind CSS</span>
      </div>
    </footer>
  );
}
