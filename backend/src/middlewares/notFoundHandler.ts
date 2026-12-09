import type { NextFunction, Request, Response } from 'express';
import { API_ERROR_CODES } from '../types/api.js';
import { AppError } from '../utils/AppError.js';

/**
 * Forwards unmatched routes to the centralized error handler as a 404 error.
 */
export function notFoundHandler(req: Request, _res: Response, next: NextFunction): void {
  next(
    new AppError(
      `Route not found: ${req.method} ${req.originalUrl}`,
      404,
      API_ERROR_CODES.NOT_FOUND,
    ),
  );
}
