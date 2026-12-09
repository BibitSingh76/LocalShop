import { createContext, useMemo, type ReactNode } from 'react';
import type { AppContextValue } from '../types/app';
import { getApiBaseUrl } from '../utils/env';

export const AppContext = createContext<AppContextValue | undefined>(undefined);

interface AppProviderProps {
  children: ReactNode;
}

/**
 * Root application context provider for shared frontend configuration and state.
 */
export function AppProvider({ children }: AppProviderProps) {
  const value = useMemo<AppContextValue>(
    () => ({
      appName: 'LocalShop',
      apiBaseUrl: getApiBaseUrl(),
      isReady: true,
    }),
    [],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}
