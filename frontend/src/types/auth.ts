/** Supported user roles across the LocalShop platform. */
export const USER_ROLES = ['CUSTOMER', 'SHOPKEEPER', 'RIDER'] as const;

export type UserRole = (typeof USER_ROLES)[number];

/** Authenticated user returned by backend session endpoints. */
export interface AuthenticatedUser {
  id: string;
  mobile: string;
  role: UserRole;
  name?: string;
}

/** Request payload for POST /api/v1/auth/otp/request. */
export interface RequestOtpPayload {
  mobile: string;
}

/** Request payload for POST /api/v1/auth/otp/verify. */
export interface VerifyOtpPayload {
  mobile: string;
  otp: string;
}

/** Response data returned by POST /api/v1/auth/otp/request. */
export interface OtpDispatchData {
  mobile: string;
  expiresInSeconds: number;
  resendCooldownSeconds: number;
}

/** Response data returned by POST /api/v1/auth/otp/verify and POST /api/v1/auth/refresh. */
export interface AuthSessionData {
  user: AuthenticatedUser;
  csrfToken: string;
}

/** Response data returned by GET /api/v1/auth/me. */
export interface AuthMeData {
  user: AuthenticatedUser;
}

/** Response data returned by GET /api/v1/auth/csrf. */
export interface CsrfTokenData {
  csrfToken: string;
}

/** Response data returned by POST /api/v1/auth/logout. */
export interface LogoutData {
  loggedOut: boolean;
}

/** Response data returned by POST /api/v1/auth/logout-all. */
export interface LogoutAllData {
  revokedCount: number;
}
