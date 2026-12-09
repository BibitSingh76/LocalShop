import {
  createContext,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  clearCsrfToken,
  getCsrfToken as getCachedCsrfToken,
  isApiError,
  onSessionExpired,
  setCsrfToken,
} from '../services/apiClient';
import * as authService from '../services/authService';
import { API_ERROR_CODES } from '../types/api';
import type {
  AuthenticatedUser,
  AuthSessionData,
  LogoutAllData,
  LogoutData,
  OtpDispatchData,
  RequestOtpPayload,
  VerifyOtpPayload,
} from '../types/auth';

export interface AuthContextValue {
  user: AuthenticatedUser | null;
  isAuthenticated: boolean;
  isInitializing: boolean;
  requestOtp: (payload: RequestOtpPayload) => Promise<OtpDispatchData>;
  verifyOtp: (payload: VerifyOtpPayload) => Promise<AuthSessionData>;
  refreshSession: () => Promise<AuthSessionData>;
  logout: () => Promise<LogoutData>;
  logoutAll: () => Promise<LogoutAllData>;
}

export const AuthContext = createContext<AuthContextValue | undefined>(undefined);

interface AuthProviderProps {
  children: ReactNode;
}

/**
 * Provides cookie-backed authentication state, OTP sign-in actions,
 * single-flight session hydration, and safe cleanup on unmount.
 */
export function AuthProvider({ children }: AuthProviderProps) {
  const [user, setUser] = useState<AuthenticatedUser | null>(null);
  const [isInitializing, setIsInitializing] = useState<boolean>(true);
  const isMountedRef = useRef<boolean>(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    return onSessionExpired(() => {
      if (isMountedRef.current) {
        setUser(null);
      }
    });
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let isCurrentEffect = true;

    async function initializeSession(): Promise<void> {
      try {
        const meData = await authService.getCurrentUser(controller.signal);

        if (!getCachedCsrfToken()) {
          const csrfData = await authService.getCsrfToken(controller.signal).catch(() => undefined);
          if (csrfData?.csrfToken) {
            setCsrfToken(csrfData.csrfToken);
          }
        }

        if (isCurrentEffect && isMountedRef.current) {
          setUser(meData.user);
          setIsInitializing(false);
        }
      } catch (error: unknown) {
        if (
          controller.signal.aborted ||
          (isApiError(error) && error.code === API_ERROR_CODES.REQUEST_CANCELED)
        ) {
          return;
        }

        if (isCurrentEffect && isMountedRef.current) {
          setUser(null);
          setIsInitializing(false);
        }
      }
    }

    void initializeSession();

    return () => {
      isCurrentEffect = false;
      controller.abort();
    };
  }, []);

  const requestOtp = useCallback(async (payload: RequestOtpPayload): Promise<OtpDispatchData> => {
    return authService.requestOtp(payload);
  }, []);

  const verifyOtp = useCallback(async (payload: VerifyOtpPayload): Promise<AuthSessionData> => {
    const session = await authService.verifyOtp(payload);
    setCsrfToken(session.csrfToken);
    if (isMountedRef.current) {
      setUser(session.user);
    }
    return session;
  }, []);

  const refreshSession = useCallback(async (): Promise<AuthSessionData> => {
    const session = await authService.refreshSession();
    setCsrfToken(session.csrfToken);
    if (isMountedRef.current) {
      setUser(session.user);
    }
    return session;
  }, []);

  const logout = useCallback(async (): Promise<LogoutData> => {
    try {
      return await authService.logout();
    } finally {
      clearCsrfToken();
      if (isMountedRef.current) {
        setUser(null);
      }
    }
  }, []);

  const logoutAll = useCallback(async (): Promise<LogoutAllData> => {
    try {
      return await authService.logoutAll();
    } finally {
      clearCsrfToken();
      if (isMountedRef.current) {
        setUser(null);
      }
    }
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      isAuthenticated: user !== null,
      isInitializing,
      requestOtp,
      verifyOtp,
      refreshSession,
      logout,
      logoutAll,
    }),
    [user, isInitializing, requestOtp, verifyOtp, refreshSession, logout, logoutAll],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
