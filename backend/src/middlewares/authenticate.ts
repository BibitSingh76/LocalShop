import type { NextFunction, Request, Response } from 'express';
import { findUserById } from '../repositories/userRepository.js';
import { API_ERROR_CODES } from '../types/api.js';
import { AppError } from '../utils/AppError.js';
import { ACCESS_TOKEN_COOKIE_NAME } from '../utils/cookies.js';
import { verifyAccessToken } from '../utils/token.js';

/**
 * Verifies the HttpOnly access token cookie, confirms the user account is active,
 * and attaches a safe AuthenticatedUser object to req.user.
 */
export async function authenticate(
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const cookies = req.cookies as Record<string, unknown> | undefined;
    const token = cookies?.[ACCESS_TOKEN_COOKIE_NAME];

    if (typeof token !== 'string' || !token.trim()) {
      next(new AppError('Authentication required.', 401, API_ERROR_CODES.UNAUTHORIZED));
      return;
    }

    const payload = verifyAccessToken(token);
    const user = await findUserById(payload.sub);

    if (!user || !user.isActive || user.status !== 'ACTIVE' || user.role !== payload.role) {
      next(new AppError('Authentication session is inactive.', 401, API_ERROR_CODES.UNAUTHORIZED));
      return;
    }

    req.user = {
      id: user.id,
      mobile: user.mobile,
      role: user.role,
      ...(user.name ? { name: user.name } : {}),
    };

    next();
  } catch (error) {
    next(error);
  }
}
