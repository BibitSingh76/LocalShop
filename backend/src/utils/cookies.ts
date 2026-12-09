import crypto from 'node:crypto';
import type { CookieOptions, Response } from 'express';
import { env } from '../config/env.js';
import { parseDurationToMs } from './token.js';

export const ACCESS_TOKEN_COOKIE_NAME = 'localshop_access_token';
export const REFRESH_TOKEN_COOKIE_NAME = 'localshop_refresh_token';

export interface AuthCookieTokens {
  accessToken: string;
  refreshToken: string;
}

function buildBaseCookieOptions(httpOnly: boolean, path: string): CookieOptions {
  return {
    httpOnly,
    secure: env.cookieSecure,
    sameSite: env.cookieSameSite,
    path,
    ...(env.cookieDomain ? { domain: env.cookieDomain } : {}),
  };
}

/**
 * Returns HttpOnly cookie options for short-lived access tokens.
 */
export function getAccessTokenCookieOptions(): CookieOptions {
  return {
    ...buildBaseCookieOptions(true, env.apiPrefix),
    maxAge: parseDurationToMs(env.jwtAccessExpiresIn),
  };
}

/**
 * Returns HttpOnly cookie options for refresh tokens, scoped strictly to auth endpoints.
 */
export function getRefreshTokenCookieOptions(): CookieOptions {
  return {
    ...buildBaseCookieOptions(true, `${env.apiPrefix}/auth`),
    maxAge: parseDurationToMs(env.jwtRefreshExpiresIn),
  };
}

/**
 * Returns JS-readable cookie options for double-submit CSRF tokens.
 */
export function getCsrfCookieOptions(): CookieOptions {
  return {
    ...buildBaseCookieOptions(false, '/'),
    maxAge: parseDurationToMs(env.jwtRefreshExpiresIn),
  };
}

/**
 * Attaches HttpOnly access and refresh token cookies to the HTTP response.
 */
export function setAuthCookies(res: Response, { accessToken, refreshToken }: AuthCookieTokens): void {
  res.cookie(ACCESS_TOKEN_COOKIE_NAME, accessToken, getAccessTokenCookieOptions());
  res.cookie(REFRESH_TOKEN_COOKIE_NAME, refreshToken, getRefreshTokenCookieOptions());
}

/**
 * Clears HttpOnly access and refresh token cookies using matching path and domain attributes.
 */
export function clearAuthCookies(res: Response): void {
  res.clearCookie(ACCESS_TOKEN_COOKIE_NAME, buildBaseCookieOptions(true, env.apiPrefix));
  res.clearCookie(REFRESH_TOKEN_COOKIE_NAME, buildBaseCookieOptions(true, `${env.apiPrefix}/auth`));
}

/**
 * Generates a cryptographically random CSRF token string.
 */
export function generateCsrfToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

/**
 * Sets a readable CSRF cookie for frontend double-submit header verification and returns its value.
 */
export function setCsrfCookie(res: Response, token: string = generateCsrfToken()): string {
  res.cookie(env.csrfCookieName, token, getCsrfCookieOptions());
  return token;
}

/**
 * Clears the CSRF cookie using matching attributes.
 */
export function clearCsrfCookie(res: Response): void {
  res.clearCookie(env.csrfCookieName, buildBaseCookieOptions(false, '/'));
}
