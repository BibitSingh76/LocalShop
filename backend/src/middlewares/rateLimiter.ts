import rateLimit, { type RateLimitRequestHandler } from 'express-rate-limit';
import { env } from '../config/env.js';
import { API_ERROR_CODES } from '../types/api.js';
import { AppError } from '../utils/AppError.js';

export interface RateLimiterOptions {
  windowMs: number;
  limit: number;
  message: string;
}

/**
 * Builds an express-rate-limit middleware forwarding 429 errors through the
 * centralized error handler.
 *
 * Note: Uses the default in-memory MemoryStore, which is suitable only for a
 * single backend instance. Production multi-instance deployments must configure
 * a shared external store (such as Redis).
 */
export function createRateLimiter({
  windowMs,
  limit,
  message,
}: RateLimiterOptions): RateLimitRequestHandler {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, _res, next) => {
      next(new AppError(message, 429, API_ERROR_CODES.TOO_MANY_REQUESTS));
    },
  });
}

/**
 * Rate limiter for OTP dispatch endpoints, bounded by OTP cooldown/expiry settings.
 */
export const otpRequestRateLimiter: RateLimitRequestHandler = createRateLimiter({
  windowMs: env.otpExpiresInSeconds * 1000,
  limit: Math.max(env.otpMaxAttempts, 5),
  message: 'Too many OTP requests. Please wait before requesting another code.',
});

/**
 * Rate limiter for OTP verification endpoints, tied to environment OTP attempt limits.
 */
export const otpVerifyRateLimiter: RateLimitRequestHandler = createRateLimiter({
  windowMs: env.otpExpiresInSeconds * 1000,
  limit: env.otpMaxAttempts * 2,
  message: 'Too many OTP verification attempts. Please try again later.',
});

/**
 * Rate limiter for token refresh endpoints.
 */
export const refreshRateLimiter: RateLimitRequestHandler = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  message: 'Too many token refresh requests. Please try again later.',
});
