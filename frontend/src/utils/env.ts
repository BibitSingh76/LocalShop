const DEFAULT_API_BASE_URL = 'http://localhost:5000/api/v1';

/**
 * Returns the configured backend API base URL with trailing slashes removed.
 */
export function getApiBaseUrl(): string {
  const configured = import.meta.env.VITE_API_BASE_URL?.trim();
  const baseUrl = configured && configured.length > 0 ? configured : DEFAULT_API_BASE_URL;
  return baseUrl.replace(/\/+$/, '');
}
