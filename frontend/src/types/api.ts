/** Standard API and client transport error codes. */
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
  NETWORK_ERROR: 'NETWORK_ERROR',
  REQUEST_TIMEOUT: 'REQUEST_TIMEOUT',
  REQUEST_CANCELED: 'REQUEST_CANCELED',
  UNKNOWN_ERROR: 'UNKNOWN_ERROR',
} as const;

export type ApiErrorCode = (typeof API_ERROR_CODES)[keyof typeof API_ERROR_CODES] | (string & {});

/** Field-level validation error entry returned by backend validation errors. */
export interface ValidationErrorDetail {
  field: string;
  message: string;
  code?: string;
}

/** Standard success response envelope returned by backend endpoints. */
export interface ApiResponse<T> {
  success: true;
  message: string;
  data: T;
}

/** Standard error response envelope returned by backend endpoints. */
export interface ApiErrorResponse {
  success: false;
  message: string;
  code: ApiErrorCode;
  details?: ValidationErrorDetail[];
}

/** Standard pagination metadata for future list responses. */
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

/** Normalized error object produced by the Axios client. */
export interface ApiError {
  status: number | null;
  message: string;
  code: ApiErrorCode;
  details?: ValidationErrorDetail[];
  isNetworkError: boolean;
}
