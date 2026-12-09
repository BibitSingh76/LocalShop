import { useContext } from 'react';
import { AppContext } from '../context/AppContext';
import type { AppContextValue } from '../types/app';

/**
 * Accesses the shared AppContext value and enforces provider usage.
 */
export function useApp(): AppContextValue {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error('useApp must be used within an AppProvider.');
  }
  return context;
}
