/** Supported user roles across the LocalShop platform. */
export const USER_ROLES = ['CUSTOMER', 'SHOPKEEPER', 'RIDER'] as const;

export type UserRole = (typeof USER_ROLES)[number];

/** Explicit token discriminator to prevent access/refresh token confusion. */
export type JwtTokenType = 'access' | 'refresh';

/** Claims embedded in signed JWT access tokens. */
export interface AccessTokenPayload {
  sub: string;
  role: UserRole;
  tokenType: 'access';
  iat?: number;
  exp?: number;
}

/** Claims embedded in signed JWT refresh tokens. */
export interface RefreshTokenPayload {
  sub: string;
  sessionId: string;
  tokenFamily: string;
  jti: string;
  tokenType: 'refresh';
  iat?: number;
  exp?: number;
}

/** Authenticated principal attached to Express.Request after JWT verification. */
export interface AuthenticatedUser {
  id: string;
  mobile: string;
  role: UserRole;
  name?: string;
}

/** Request payload to initiate a mobile OTP challenge. */
export interface RequestOtpDto {
  mobile: string;
  role?: UserRole;
}

/** Request payload to verify a mobile OTP and establish a session. */
export interface VerifyOtpDto {
  mobile: string;
  otp: string;
  role?: UserRole;
}

/** Safe OTP dispatch response DTO (never contains the plaintext OTP). */
export interface OtpDispatchResponseDto {
  mobile: string;
  role: UserRole;
  expiresInSeconds: number;
  resendCooldownSeconds: number;
}

/** Public authenticated session payload returned in API responses (never contains tokens). */
export interface AuthSessionResponseDto {
  user: AuthenticatedUser;
}

/** CSRF token response payload for client synchronization. */
export interface CsrfTokenResponseDto {
  csrfToken: string;
}
