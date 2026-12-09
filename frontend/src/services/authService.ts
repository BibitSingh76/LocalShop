import type { AxiosResponse } from 'axios';
import type { ApiResponse } from '../types/api';
import type {
  AuthMeData,
  AuthSessionData,
  CsrfTokenData,
  LogoutAllData,
  LogoutData,
  OtpDispatchData,
  RequestOtpPayload,
  VerifyOtpPayload,
} from '../types/auth';
import { apiClient } from './apiClient';

function unwrapApiData<T>(response: AxiosResponse<ApiResponse<T>>): T {
  return response.data.data;
}

/**
 * Initiates a mobile OTP challenge for an eligible account or new customer.
 */
export async function requestOtp(
  payload: RequestOtpPayload,
  signal?: AbortSignal,
): Promise<OtpDispatchData> {
  const response = await apiClient.post<ApiResponse<OtpDispatchData>>(
    '/auth/otp/request',
    payload,
    { signal },
  );
  return unwrapApiData(response);
}

/**
 * Verifies a 6-digit OTP and establishes HttpOnly auth cookies and a CSRF token.
 */
export async function verifyOtp(
  payload: VerifyOtpPayload,
  signal?: AbortSignal,
): Promise<AuthSessionData> {
  const response = await apiClient.post<ApiResponse<AuthSessionData>>(
    '/auth/otp/verify',
    payload,
    { signal },
  );
  return unwrapApiData(response);
}

/**
 * Retrieves the currently authenticated user profile from the active session cookie.
 */
export async function getCurrentUser(signal?: AbortSignal): Promise<AuthMeData> {
  const response = await apiClient.get<ApiResponse<AuthMeData>>('/auth/me', { signal });
  return unwrapApiData(response);
}

/**
 * Requests a fresh double-submit CSRF cookie and token value.
 */
export async function getCsrfToken(signal?: AbortSignal): Promise<CsrfTokenData> {
  const response = await apiClient.get<ApiResponse<CsrfTokenData>>('/auth/csrf', { signal });
  return unwrapApiData(response);
}

/**
 * Rotates the refresh session cookie and issues fresh auth and CSRF cookies.
 */
export async function refreshSession(signal?: AbortSignal): Promise<AuthSessionData> {
  const response = await apiClient.post<ApiResponse<AuthSessionData>>(
    '/auth/refresh',
    undefined,
    { signal },
  );
  return unwrapApiData(response);
}

/**
 * Revokes the current refresh session and clears authentication cookies.
 */
export async function logout(signal?: AbortSignal): Promise<LogoutData> {
  const response = await apiClient.post<ApiResponse<LogoutData>>(
    '/auth/logout',
    undefined,
    { signal },
  );
  return unwrapApiData(response);
}

/**
 * Revokes all active sessions for the authenticated user and clears cookies.
 */
export async function logoutAll(signal?: AbortSignal): Promise<LogoutAllData> {
  const response = await apiClient.post<ApiResponse<LogoutAllData>>(
    '/auth/logout-all',
    undefined,
    { signal },
  );
  return unwrapApiData(response);
}
