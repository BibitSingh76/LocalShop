import type { Response } from 'express';
import type { ApiResponse } from '../types/api.js';

interface SendSuccessOptions<T> {
  message: string;
  data: T;
  statusCode?: number;
}

/**
 * Sends a standardized JSON success response conforming to ApiResponse<T>.
 */
export function sendSuccess<T>(
  res: Response<ApiResponse<T>>,
  { message, data, statusCode = 200 }: SendSuccessOptions<T>,
): void {
  res.status(statusCode).json({
    success: true,
    message,
    data,
  });
}
