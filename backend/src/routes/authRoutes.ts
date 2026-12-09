import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { authController as defaultAuthController, type AuthController } from '../controllers/authController.js';
import { authenticate as defaultAuthenticate } from '../middlewares/authenticate.js';
import { csrfProtection } from '../middlewares/csrfProtection.js';
import {
  otpRequestRateLimiter,
  otpVerifyRateLimiter,
  refreshRateLimiter,
} from '../middlewares/rateLimiter.js';
import { validateRequest } from '../middlewares/validateRequest.js';

export const requestOtpBodySchema = z.object({
  mobile: z
    .string()
    .trim()
    .min(7, 'Mobile number must be at least 7 characters.')
    .max(20, 'Mobile number must not exceed 20 characters.'),
});

export const verifyOtpBodySchema = z.object({
  mobile: z
    .string()
    .trim()
    .min(7, 'Mobile number must be at least 7 characters.')
    .max(20, 'Mobile number must not exceed 20 characters.'),
  otp: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'OTP must be a 6-digit numeric code.'),
});

export interface AuthRouterOptions {
  controller?: AuthController;
  authenticateMiddleware?: RequestHandler;
  otpRequestLimiter?: RequestHandler;
  otpVerifyLimiter?: RequestHandler;
  refreshLimiter?: RequestHandler;
}

/**
 * Builds the Express router for /api/v1/auth endpoints.
 */
export function createAuthRouter({
  controller = defaultAuthController,
  authenticateMiddleware = defaultAuthenticate,
  otpRequestLimiter = otpRequestRateLimiter,
  otpVerifyLimiter = otpVerifyRateLimiter,
  refreshLimiter = refreshRateLimiter,
}: AuthRouterOptions = {}): Router {
  const router = Router();

  router.post(
    '/otp/request',
    otpRequestLimiter,
    validateRequest({ body: requestOtpBodySchema }),
    controller.requestOtp,
  );

  router.post(
    '/otp/verify',
    otpVerifyLimiter,
    validateRequest({ body: verifyOtpBodySchema }),
    controller.verifyOtp,
  );

  router.post(
    '/refresh',
    refreshLimiter,
    csrfProtection,
    controller.refreshSession,
  );

  router.post(
    '/logout',
    authenticateMiddleware,
    csrfProtection,
    controller.logout,
  );

  router.post(
    '/logout-all',
    authenticateMiddleware,
    csrfProtection,
    controller.logoutAll,
  );

  router.get('/me', authenticateMiddleware, controller.getMe);

  router.get('/csrf', controller.getCsrfToken);

  return router;
}

export const authRouter: Router = createAuthRouter();
