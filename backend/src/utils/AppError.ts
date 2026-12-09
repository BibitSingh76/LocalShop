import { API_ERROR_CODES, type ApiErrorCode, type ValidationErrorDetail } from '../types/api.js';

const DEFAULT_CODES_BY_STATUS: Record<number, ApiErrorCode> = {
  400: API_ERROR_CODES.BAD_REQUEST,
  401: API_ERROR_CODES.UNAUTHORIZED,
  403: API_ERROR_CODES.FORBIDDEN,
  404: API_ERROR_CODES.NOT_FOUND,
  409: API_ERROR_CODES.CONFLICT,
  422: API_ERROR_CODES.VALIDATION_ERROR,
  429: API_ERROR_CODES.TOO_MANY_REQUESTS,
  500: API_ERROR_CODES.INTERNAL_SERVER_ERROR,
  503: API_ERROR_CODES.SERVICE_UNAVAILABLE,
};

/**
 * Operational application error carrying HTTP status code, machine-readable code,
 * and optional structured validation details.
 */
export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: ApiErrorCode;
  public readonly details?: ValidationErrorDetail[];
  public readonly isOperational: boolean;

  constructor(
    message: string,
    statusCode = 500,
    code?: ApiErrorCode,
    details?: ValidationErrorDetail[],
  ) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code =
      code ?? DEFAULT_CODES_BY_STATUS[statusCode] ?? API_ERROR_CODES.INTERNAL_SERVER_ERROR;
    this.details = details;
    this.isOperational = true;
    Error.captureStackTrace(this, this.constructor);
  }
}
