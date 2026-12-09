import crypto from 'node:crypto';
import jwt, { type JwtPayload, type SignOptions } from 'jsonwebtoken';
import { env, type JwtDurationString } from '../config/env.js';
import { API_ERROR_CODES } from '../types/api.js';
import {
  USER_ROLES,
  type AccessTokenPayload,
  type RefreshTokenPayload,
  type UserRole,
} from '../types/auth.js';
import { AppError } from './AppError.js';

const DURATION_MULTIPLIERS_MS: Record<'s' | 'm' | 'h' | 'd', number> = {
  s: 1_000,
  m: 60_000,
  h: 3_600_000,
  d: 86_400_000,
};

const JWT_ALGORITHM = 'HS256' as const;

export interface SignAccessTokenInput {
  userId: string;
  role: UserRole;
}

export interface SignRefreshTokenInput {
  userId: string;
  sessionId: string;
  tokenFamily: string;
  jti: string;
}

/**
 * Converts a validated JWT duration string (e.g. "15m", "7d") into milliseconds.
 */
export function parseDurationToMs(duration: JwtDurationString): number {
  const unit = duration.slice(-1) as 's' | 'm' | 'h' | 'd';
  const amount = Number(duration.slice(0, -1));
  return amount * DURATION_MULTIPLIERS_MS[unit];
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isUserRole(value: unknown): value is UserRole {
  return typeof value === 'string' && (USER_ROLES as readonly string[]).includes(value);
}

function isJwtObject(decoded: string | JwtPayload): decoded is JwtPayload {
  return typeof decoded === 'object' && decoded !== null;
}

/**
 * Signs a short-lived JWT access token using HS256 and the access-token secret.
 */
export function signAccessToken({ userId, role }: SignAccessTokenInput): string {
  const options: SignOptions = {
    algorithm: JWT_ALGORITHM,
    expiresIn: env.jwtAccessExpiresIn,
    subject: userId,
  };

  return jwt.sign({ role, tokenType: 'access' }, env.jwtAccessSecret, options);
}

/**
 * Verifies a JWT access token, enforcing HS256, tokenType "access", and required claims.
 */
export function verifyAccessToken(token: string): AccessTokenPayload {
  if (!isNonEmptyString(token)) {
    throw new AppError('Authentication required.', 401, API_ERROR_CODES.UNAUTHORIZED);
  }

  let decoded: string | JwtPayload;
  try {
    decoded = jwt.verify(token, env.jwtAccessSecret, {
      algorithms: [JWT_ALGORITHM],
    });
  } catch {
    throw new AppError('Invalid or expired access token.', 401, API_ERROR_CODES.UNAUTHORIZED);
  }

  if (
    !isJwtObject(decoded) ||
    decoded.tokenType !== 'access' ||
    !isNonEmptyString(decoded.sub) ||
    !isUserRole(decoded.role)
  ) {
    throw new AppError('Invalid access token claims.', 401, API_ERROR_CODES.UNAUTHORIZED);
  }

  return {
    sub: decoded.sub,
    role: decoded.role,
    tokenType: 'access',
    ...(typeof decoded.iat === 'number' ? { iat: decoded.iat } : {}),
    ...(typeof decoded.exp === 'number' ? { exp: decoded.exp } : {}),
  };
}

/**
 * Signs a JWT refresh token using HS256 and the dedicated refresh-token secret.
 */
export function signRefreshToken({
  userId,
  sessionId,
  tokenFamily,
  jti,
}: SignRefreshTokenInput): string {
  const options: SignOptions = {
    algorithm: JWT_ALGORITHM,
    expiresIn: env.jwtRefreshExpiresIn,
    subject: userId,
    jwtid: jti,
  };

  return jwt.sign(
    {
      sessionId,
      tokenFamily,
      tokenType: 'refresh',
    },
    env.jwtRefreshSecret,
    options,
  );
}

/**
 * Verifies a JWT refresh token, enforcing HS256, tokenType "refresh", and required claims.
 */
export function verifyRefreshToken(token: string): RefreshTokenPayload {
  if (!isNonEmptyString(token)) {
    throw new AppError('Refresh token required.', 401, API_ERROR_CODES.UNAUTHORIZED);
  }

  let decoded: string | JwtPayload;
  try {
    decoded = jwt.verify(token, env.jwtRefreshSecret, {
      algorithms: [JWT_ALGORITHM],
    });
  } catch {
    throw new AppError('Invalid or expired refresh token.', 401, API_ERROR_CODES.UNAUTHORIZED);
  }

  if (
    !isJwtObject(decoded) ||
    decoded.tokenType !== 'refresh' ||
    !isNonEmptyString(decoded.sub) ||
    !isNonEmptyString(decoded.sessionId) ||
    !isNonEmptyString(decoded.tokenFamily) ||
    !isNonEmptyString(decoded.jti)
  ) {
    throw new AppError('Invalid refresh token claims.', 401, API_ERROR_CODES.UNAUTHORIZED);
  }

  return {
    sub: decoded.sub,
    sessionId: decoded.sessionId,
    tokenFamily: decoded.tokenFamily,
    jti: decoded.jti,
    tokenType: 'refresh',
    ...(typeof decoded.iat === 'number' ? { iat: decoded.iat } : {}),
    ...(typeof decoded.exp === 'number' ? { exp: decoded.exp } : {}),
  };
}

/**
 * Computes a deterministic SHA-256 hex digest of a refresh token for database storage.
 */
export function hashRefreshToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

/**
 * Performs constant-time comparison between a raw refresh token and a stored SHA-256 hex digest.
 */
export function verifyRefreshTokenHash(token: string, expectedHash: string): boolean {
  if (!/^[a-f0-9]{64}$/i.test(expectedHash)) {
    return false;
  }

  const computedBuffer = Buffer.from(hashRefreshToken(token), 'hex');
  const expectedBuffer = Buffer.from(expectedHash, 'hex');

  if (computedBuffer.length !== expectedBuffer.length) {
    return false;
  }

  return crypto.timingSafeEqual(computedBuffer, expectedBuffer);
}
