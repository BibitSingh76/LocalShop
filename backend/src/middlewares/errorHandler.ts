import type { NextFunction, Request, Response } from 'express';
import { env } from '../config/env.js';
import { API_ERROR_CODES, type ApiErrorResponse } from '../types/api.js';
import { AppError } from '../utils/AppError.js';

function isJsonSyntaxError(error: unknown): error is SyntaxError & { status: number } {
  return error instanceof SyntaxError && 'status' in error && error.status === 400;
}

/**
 * Centralized Express error-handling middleware returning consistent JSON error responses.
 */
export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response<ApiErrorResponse>,
  _next: NextFunction,
): void {
  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      success: false,
      message: err.message,
      code: err.code,
      ...(err.details && err.details.length > 0 ? { details: err.details } : {}),
    });
    return;
  }

  if (isJsonSyntaxError(err)) {
    res.status(400).json({
      success: false,
      message: 'Invalid JSON request payload.',
      code: API_ERROR_CODES.INVALID_JSON,
    });
    return;
  }

  console.error('Unhandled backend error:', err);

  const isProduction = env.nodeEnv === 'production';
  const message =
    !isProduction && err instanceof Error ? err.message : 'Internal server error.';

  res.status(500).json({
    success: false,
    message,
    code: API_ERROR_CODES.INTERNAL_SERVER_ERROR,
  });
}
