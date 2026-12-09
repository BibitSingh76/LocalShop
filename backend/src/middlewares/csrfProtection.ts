import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { env } from '../config/env.js';
import { API_ERROR_CODES } from '../types/api.js';
import { AppError } from '../utils/AppError.js';

const SAFE_HTTP_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const EXPECTED_FRONTEND_ORIGIN = new URL(env.frontendUrl).origin;

function extractRequestOrigin(req: Request): string | null {
  const originHeader = req.get('origin');
  if (originHeader) {
    try {
      return new URL(originHeader).origin;
    } catch {
      return null;
    }
  }

  const refererHeader = req.get('referer');
  if (refererHeader) {
    try {
      return new URL(refererHeader).origin;
    } catch {
      return null;
    }
  }

  return null;
}

function timingSafeTokenMatch(cookieToken: string, headerToken: string): boolean {
  const cookieBuffer = Buffer.from(cookieToken, 'utf8');
  const headerBuffer = Buffer.from(headerToken, 'utf8');

  if (cookieBuffer.length === 0 || cookieBuffer.length !== headerBuffer.length) {
    return false;
  }

  return crypto.timingSafeEqual(cookieBuffer, headerBuffer);
}

/**
 * Validates Origin/Referer and double-submit CSRF cookie/header tokens
 * on state-changing requests for cookie-authenticated endpoints.
 */
export function csrfProtection(req: Request, _res: Response, next: NextFunction): void {
  if (SAFE_HTTP_METHODS.has(req.method.toUpperCase())) {
    next();
    return;
  }

  const requestOrigin = extractRequestOrigin(req);
  if (!requestOrigin || requestOrigin !== EXPECTED_FRONTEND_ORIGIN) {
    next(new AppError('Forbidden request origin.', 403, API_ERROR_CODES.FORBIDDEN));
    return;
  }

  const cookies = req.cookies as Record<string, unknown> | undefined;
  const rawCookieToken = cookies?.[env.csrfCookieName];
  const rawHeaderToken = req.get(env.csrfHeaderName);

  if (
    typeof rawCookieToken !== 'string' ||
    typeof rawHeaderToken !== 'string' ||
    !rawCookieToken.trim() ||
    !rawHeaderToken.trim() ||
    !timingSafeTokenMatch(rawCookieToken.trim(), rawHeaderToken.trim())
  ) {
    next(new AppError('Invalid or missing CSRF token.', 403, API_ERROR_CODES.FORBIDDEN));
    return;
  }

  next();
}
