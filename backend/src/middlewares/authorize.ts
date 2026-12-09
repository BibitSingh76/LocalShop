import type { NextFunction, Request, Response } from 'express';
import { API_ERROR_CODES } from '../types/api.js';
import type { UserRole } from '../types/auth.js';
import { AppError } from '../utils/AppError.js';

/**
 * Enforces role-based access control against the authenticated req.user principal.
 */
export function authorize(...allowedRoles: UserRole[]) {
  if (allowedRoles.length === 0) {
    throw new Error('authorize middleware requires at least one allowed role.');
  }

  const permittedRoles = new Set<UserRole>(allowedRoles);

  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(new AppError('Authentication required.', 401, API_ERROR_CODES.UNAUTHORIZED));
      return;
    }

    if (!permittedRoles.has(req.user.role)) {
      next(
        new AppError(
          'You do not have permission to access this resource.',
          403,
          API_ERROR_CODES.FORBIDDEN,
        ),
      );
      return;
    }

    next();
  };
}
