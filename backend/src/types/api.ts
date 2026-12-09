import type { DatabaseHealth } from '../config/database.js';

/** Standard foundational error codes shared across API modules. */
export const API_ERROR_CODES = {
  BAD_REQUEST: 'BAD_REQUEST',
  INVALID_JSON: 'INVALID_JSON',
  UNAUTHORIZED: 'UNAUTHORIZED',
  FORBIDDEN: 'FORBIDDEN',
  NOT_FOUND: 'NOT_FOUND',
  CONFLICT: 'CONFLICT',
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  TOO_MANY_REQUESTS: 'TOO_MANY_REQUESTS',
  INTERNAL_SERVER_ERROR: 'INTERNAL_SERVER_ERROR',
  SERVICE_UNAVAILABLE: 'SERVICE_UNAVAILABLE',
} as const;

export type ApiErrorCode = (typeof API_ERROR_CODES)[keyof typeof API_ERROR_CODES] | (string & {});

/** Field-level validation error entry included in error responses when applicable. */
export interface ValidationErrorDetail {
  field: string;
  message: string;
  code?: string;
}

/** Standard success response envelope aligned with the frontend API client. */
export interface ApiResponse<T> {
  success: true;
  message: string;
  data: T;
}

/** Standard error response envelope aligned with the frontend error normalizer. */
export interface ApiErrorResponse {
  success: false;
  message: string;
  code: ApiErrorCode;
  details?: ValidationErrorDetail[];
}

/** Standard pagination metadata for future list endpoints. */
export interface PaginationMeta {
  page: number;
  limit: number;
  totalItems: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPrevPage: boolean;
}

/** Standard paginated list payload wrapped inside ApiResponse.data. */
export interface PaginatedData<T> {
  items: T[];
  pagination: PaginationMeta;
}

/** Payload returned by the health check endpoint. */
export interface HealthStatusData {
  status: 'ok';
  service: string;
  environment: string;
  timestamp: string;
  database: DatabaseHealth;
}
