import type { NextFunction, Request, Response } from 'express';
import {
  authService as defaultAuthService,
  type AuthService,
  type ClientRequestMeta,
} from '../services/authService.js';
import { API_ERROR_CODES, type ApiResponse } from '../types/api.js';
import type { AuthenticatedUser, CsrfTokenResponseDto } from '../types/auth.js';
import { AppError } from '../utils/AppError.js';
import {
  clearAuthCookies,
  clearCsrfCookie,
  REFRESH_TOKEN_COOKIE_NAME,
  setAuthCookies,
  setCsrfCookie,
} from '../utils/cookies.js';
import { sendSuccess } from '../utils/api.js';

export interface PublicOtpDispatchData {
  mobile: string;
  expiresInSeconds: number;
  resendCooldownSeconds: number;
}

export interface AuthSessionData {
  user: AuthenticatedUser;
  csrfToken: string;
}

export interface AuthController {
  requestOtp(
    req: Request,
    res: Response<ApiResponse<PublicOtpDispatchData>>,
    next: NextFunction,
  ): Promise<void>;
  verifyOtp(
    req: Request,
    res: Response<ApiResponse<AuthSessionData>>,
    next: NextFunction,
  ): Promise<void>;
  refreshSession(
    req: Request,
    res: Response<ApiResponse<AuthSessionData>>,
    next: NextFunction,
  ): Promise<void>;
  logout(
    req: Request,
    res: Response<ApiResponse<{ loggedOut: boolean }>>,
    next: NextFunction,
  ): Promise<void>;
  logoutAll(
    req: Request,
    res: Response<ApiResponse<{ revokedCount: number }>>,
    next: NextFunction,
  ): Promise<void>;
  getMe(
    req: Request,
    res: Response<ApiResponse<{ user: AuthenticatedUser }>>,
    next: NextFunction,
  ): Promise<void>;
  getCsrfToken(
    req: Request,
    res: Response<ApiResponse<CsrfTokenResponseDto>>,
    next: NextFunction,
  ): void;
}

function extractClientMeta(req: Request): ClientRequestMeta {
  const userAgent = req.get('user-agent');
  const ipAddress = req.ip;
  return {
    ...(userAgent ? { userAgent } : {}),
    ...(ipAddress ? { ipAddress } : {}),
  };
}

function readCookieString(req: Request, cookieName: string): string | undefined {
  const cookies = req.cookies as Record<string, unknown> | undefined;
  const rawValue = cookies?.[cookieName];
  if (typeof rawValue !== 'string') {
    return undefined;
  }
  const trimmed = rawValue.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

/**
 * Creates Express HTTP handlers for authentication endpoints backed by AuthService.
 */
export function createAuthController(service: AuthService = defaultAuthService): AuthController {
  return {
    async requestOtp(req, res, next) {
      try {
        const { mobile } = req.body as { mobile: string };
        const result = await service.requestOtp({ mobile });

        sendSuccess(res, {
          message: 'If the mobile number is eligible, a verification code has been sent.',
          data: {
            mobile: result.mobile,
            expiresInSeconds: result.expiresInSeconds,
            resendCooldownSeconds: result.resendCooldownSeconds,
          },
        });
      } catch (error) {
        next(error);
      }
    },

    async verifyOtp(req, res, next) {
      try {
        const { mobile, otp } = req.body as { mobile: string; otp: string };
        const result = await service.authenticateWithOtp({
          mobile,
          otp,
          clientMeta: extractClientMeta(req),
        });

        setAuthCookies(res, result.tokens);
        const csrfToken = setCsrfCookie(res);

        sendSuccess(res, {
          message: 'Authentication successful.',
          data: {
            user: result.user,
            csrfToken,
          },
        });
      } catch (error) {
        next(error);
      }
    },

    async refreshSession(req, res, next) {
      try {
        const refreshToken = readCookieString(req, REFRESH_TOKEN_COOKIE_NAME);
        if (!refreshToken) {
          next(new AppError('Refresh token required.', 401, API_ERROR_CODES.UNAUTHORIZED));
          return;
        }

        const result = await service.refreshAuthSession({
          refreshToken,
          clientMeta: extractClientMeta(req),
        });

        setAuthCookies(res, result.tokens);
        const csrfToken = setCsrfCookie(res);

        sendSuccess(res, {
          message: 'Session refreshed successfully.',
          data: {
            user: result.user,
            csrfToken,
          },
        });
      } catch (error) {
        next(error);
      }
    },

    async logout(req, res, next) {
      try {
        const refreshToken = readCookieString(req, REFRESH_TOKEN_COOKIE_NAME);
        await service.logoutCurrentSession(refreshToken);

        clearAuthCookies(res);
        clearCsrfCookie(res);

        sendSuccess(res, {
          message: 'Logged out successfully.',
          data: { loggedOut: true },
        });
      } catch (error) {
        next(error);
      }
    },

    async logoutAll(req, res, next) {
      try {
        if (!req.user) {
          next(new AppError('Authentication required.', 401, API_ERROR_CODES.UNAUTHORIZED));
          return;
        }

        const result = await service.logoutAllSessions(req.user.id);

        clearAuthCookies(res);
        clearCsrfCookie(res);

        sendSuccess(res, {
          message: 'All sessions logged out successfully.',
          data: { revokedCount: result.revokedCount },
        });
      } catch (error) {
        next(error);
      }
    },

    async getMe(req, res, next) {
      try {
        if (!req.user) {
          next(new AppError('Authentication required.', 401, API_ERROR_CODES.UNAUTHORIZED));
          return;
        }

        const user = await service.getAuthenticatedUser(req.user.id);

        sendSuccess(res, {
          message: 'Authenticated user retrieved.',
          data: { user },
        });
      } catch (error) {
        next(error);
      }
    },

    getCsrfToken(_req, res, next) {
      try {
        const csrfToken = setCsrfCookie(res);

        sendSuccess(res, {
          message: 'CSRF token issued.',
          data: { csrfToken },
        });
      } catch (error) {
        next(error);
      }
    },
  };
}

export const authController: AuthController = createAuthController();
