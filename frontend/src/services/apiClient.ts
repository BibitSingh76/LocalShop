import axios, {
  AxiosError,
  type AxiosInstance,
  type AxiosResponse,
  type InternalAxiosRequestConfig,
} from 'axios';
import {
  API_ERROR_CODES,
  type ApiError,
  type ApiErrorCode,
  type ApiResponse,
  type ValidationErrorDetail,
} from '../types/api';
import type { AuthSessionData, CsrfTokenData } from '../types/auth';
import { getApiBaseUrl } from '../utils/env';

declare module 'axios' {
  export interface AxiosRequestConfig {
    _retry?: boolean;
    _skipAuthRefresh?: boolean;
  }

  export interface InternalAxiosRequestConfig {
    _retry?: boolean;
    _skipAuthRefresh?: boolean;
  }
}

interface RawErrorPayload {
  success?: boolean;
  message?: string;
  code?: string;
  details?: ValidationErrorDetail[];
}

export type SessionExpiredCallback = () => void;

const CSRF_COOKIE_NAME = 'localshop_csrf';
const CSRF_HEADER_NAME = 'X-CSRF-Token';
const STATE_CHANGING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const REFRESH_EXCLUDED_PATHS = [
  '/auth/otp/request',
  '/auth/otp/verify',
  '/auth/refresh',
  '/auth/csrf',
] as const;
const CSRF_ISSUING_PATHS = ['/auth/csrf', '/auth/otp/verify', '/auth/refresh'] as const;

const DEFAULT_ERROR_CODE_BY_STATUS: Record<number, ApiErrorCode> = {
  400: API_ERROR_CODES.BAD_REQUEST,
  401: API_ERROR_CODES.UNAUTHORIZED,
  403: API_ERROR_CODES.FORBIDDEN,
  404: API_ERROR_CODES.NOT_FOUND,
  409: API_ERROR_CODES.CONFLICT,
  422: API_ERROR_CODES.VALIDATION_ERROR,
  429: API_ERROR_CODES.TOO_MANY_REQUESTS,
  500: API_ERROR_CODES.INTERNAL_SERVER_ERROR,
  503: API_ERROR_CODES.SERVICE_UNAVAILABLE,
};

let csrfTokenMemory: string | null = null;
let refreshPromise: Promise<void> | null = null;
let sessionExpiredHandler: SessionExpiredCallback | null = null;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isValidationErrorDetail(value: unknown): value is ValidationErrorDetail {
  if (!isRecord(value)) {
    return false;
  }

  return (
    typeof value.field === 'string' &&
    typeof value.message === 'string' &&
    (value.code === undefined || typeof value.code === 'string')
  );
}

function parseErrorPayload(value: unknown): RawErrorPayload | undefined {
  if (!isRecord(value)) {
    return undefined;
  }

  const message =
    typeof value.message === 'string' && value.message.trim() ? value.message : undefined;
  const code = typeof value.code === 'string' && value.code.trim() ? value.code : undefined;
  const details = Array.isArray(value.details)
    ? value.details.filter(isValidationErrorDetail)
    : undefined;

  if (!message && !code && (!details || details.length === 0)) {
    return undefined;
  }

  return {
    ...(typeof value.success === 'boolean' ? { success: value.success } : {}),
    ...(message ? { message } : {}),
    ...(code ? { code } : {}),
    ...(details && details.length > 0 ? { details } : {}),
  };
}

function readCsrfCookie(): string | null {
  if (typeof document === 'undefined' || typeof document.cookie !== 'string') {
    return null;
  }

  const entries = document.cookie.split(';');
  const prefix = `${CSRF_COOKIE_NAME}=`;

  for (const rawEntry of entries) {
    const entry = rawEntry.trim();
    if (!entry.startsWith(prefix)) {
      continue;
    }

    const rawValue = entry.slice(prefix.length);
    try {
      const decoded = decodeURIComponent(rawValue).trim();
      return decoded.length > 0 ? decoded : null;
    } catch {
      return null;
    }
  }

  return null;
}

/**
 * Updates the in-memory CSRF token used for state-changing API requests.
 */
export function setCsrfToken(token: string | null): void {
  const trimmed = token?.trim();
  csrfTokenMemory = trimmed && trimmed.length > 0 ? trimmed : null;
}

/**
 * Clears the cached in-memory CSRF token.
 */
export function clearCsrfToken(): void {
  csrfTokenMemory = null;
}

/**
 * Returns the latest CSRF token from memory or the readable CSRF cookie.
 */
export function getCsrfToken(): string | null {
  return csrfTokenMemory ?? readCsrfCookie();
}

/**
 * Registers a callback invoked when session refresh fails due to auth expiry/revocation.
 * Returns an unsubscribe cleanup function safe for React effect teardown.
 */
export function onSessionExpired(callback: SessionExpiredCallback): () => void {
  sessionExpiredHandler = callback;
  return () => {
    if (sessionExpiredHandler === callback) {
      sessionExpiredHandler = null;
    }
  };
}

function notifySessionExpired(): void {
  sessionExpiredHandler?.();
}

function normalizeRequestPath(url: string | undefined): string {
  if (!url) {
    return '';
  }

  const withoutQuery = url.split('?')[0] ?? '';
  try {
    if (withoutQuery.startsWith('http://') || withoutQuery.startsWith('https://')) {
      return new URL(withoutQuery).pathname;
    }
  } catch {
    return withoutQuery;
  }

  return withoutQuery.startsWith('/') ? withoutQuery : `/${withoutQuery}`;
}

function matchesRouteSuffix(url: string | undefined, suffixes: readonly string[]): boolean {
  const path = normalizeRequestPath(url);
  return suffixes.some((suffix) => path === suffix || path.endsWith(suffix));
}

function extractCsrfTokenFromResponse(response: AxiosResponse): string | null {
  if (!isRecord(response.data)) {
    return null;
  }

  const innerData = response.data.data;
  if (!isRecord(innerData)) {
    return null;
  }

  const token = innerData.csrfToken;
  return typeof token === 'string' && token.trim().length > 0 ? token.trim() : null;
}

function attachCsrfHeader(config: InternalAxiosRequestConfig): InternalAxiosRequestConfig {
  const method = (config.method ?? 'get').toUpperCase();
  if (!STATE_CHANGING_METHODS.has(method)) {
    return config;
  }

  const token = getCsrfToken();
  if (token) {
    config.headers.set(CSRF_HEADER_NAME, token);
  }

  return config;
}

/**
 * Type guard to verify whether an unknown error matches ApiError.
 */
export function isApiError(error: unknown): error is ApiError {
  if (!isRecord(error)) {
    return false;
  }

  const hasValidStatus = error.status === null || typeof error.status === 'number';
  const hasValidMessage = typeof error.message === 'string';
  const hasValidCode = typeof error.code === 'string';
  const hasValidNetworkFlag = typeof error.isNetworkError === 'boolean';
  const hasValidDetails =
    error.details === undefined ||
    (Array.isArray(error.details) && error.details.every(isValidationErrorDetail));

  return (
    hasValidStatus &&
    hasValidMessage &&
    hasValidCode &&
    hasValidNetworkFlag &&
    hasValidDetails
  );
}

/**
 * Converts an Axios or unknown error into a consistent ApiError shape.
 */
export function normalizeApiError(error: unknown): ApiError {
  if (isApiError(error)) {
    return error;
  }

  if (error instanceof AxiosError) {
    const status = error.response?.status ?? null;
    const payload = parseErrorPayload(error.response?.data);

    if (error.code === 'ERR_CANCELED') {
      return {
        status,
        message: 'Request was canceled.',
        code: API_ERROR_CODES.REQUEST_CANCELED,
        isNetworkError: false,
      };
    }

    if (error.code === 'ECONNABORTED') {
      return {
        status,
        message: 'Request timed out. Please try again.',
        code: API_ERROR_CODES.REQUEST_TIMEOUT,
        isNetworkError: true,
      };
    }

    if (status === null) {
      return {
        status: null,
        message: 'Unable to reach the server. Please check your connection and try again.',
        code: API_ERROR_CODES.NETWORK_ERROR,
        isNetworkError: true,
      };
    }

    const fallbackCode = DEFAULT_ERROR_CODE_BY_STATUS[status] ?? API_ERROR_CODES.UNKNOWN_ERROR;
    return {
      status,
      message: payload?.message ?? error.message ?? 'Request failed.',
      code: payload?.code ?? fallbackCode,
      ...(payload?.details ? { details: payload.details } : {}),
      isNetworkError: false,
    };
  }

  if (error instanceof Error) {
    return {
      status: null,
      message: error.message,
      code: API_ERROR_CODES.UNKNOWN_ERROR,
      isNetworkError: false,
    };
  }

  return {
    status: null,
    message: 'An unexpected error occurred.',
    code: API_ERROR_CODES.UNKNOWN_ERROR,
    isNetworkError: false,
  };
}

/**
 * Shared Axios instance configured for LocalShop API requests.
 */
export const apiClient: AxiosInstance = axios.create({
  baseURL: getApiBaseUrl(),
  timeout: 15000,
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  },
});

async function executeSingleFlightRefresh(): Promise<void> {
  if (refreshPromise) {
    return refreshPromise;
  }

  refreshPromise = (async () => {
    if (!getCsrfToken()) {
      const csrfResponse = await apiClient.get<ApiResponse<CsrfTokenData>>('/auth/csrf', {
        _skipAuthRefresh: true,
      });
      setCsrfToken(csrfResponse.data.data.csrfToken);
    }

    const refreshResponse = await apiClient.post<ApiResponse<AuthSessionData>>(
      '/auth/refresh',
      undefined,
      { _skipAuthRefresh: true },
    );
    setCsrfToken(refreshResponse.data.data.csrfToken);
  })().finally(() => {
    refreshPromise = null;
  });

  return refreshPromise;
}

apiClient.interceptors.request.use(attachCsrfHeader);

apiClient.interceptors.response.use(
  (response) => {
    if (matchesRouteSuffix(response.config.url, CSRF_ISSUING_PATHS)) {
      const token = extractCsrfTokenFromResponse(response);
      if (token) {
        setCsrfToken(token);
      }
    }
    return response;
  },
  async (error: unknown) => {
    if (error instanceof AxiosError) {
      const status = error.response?.status ?? null;
      const originalConfig = error.config;

      const shouldAttemptRefresh =
        status === 401 &&
        originalConfig !== undefined &&
        !originalConfig._retry &&
        !originalConfig._skipAuthRefresh &&
        !matchesRouteSuffix(originalConfig.url, REFRESH_EXCLUDED_PATHS);

      if (shouldAttemptRefresh) {
        originalConfig._retry = true;

        try {
          await executeSingleFlightRefresh();
          return await apiClient(originalConfig);
        } catch (refreshError: unknown) {
          const normalizedRefreshError = normalizeApiError(refreshError);
          if (!normalizedRefreshError.isNetworkError) {
            clearCsrfToken();
            notifySessionExpired();
          }
          return Promise.reject(normalizedRefreshError);
        }
      }
    }

    return Promise.reject(normalizeApiError(error));
  },
);
