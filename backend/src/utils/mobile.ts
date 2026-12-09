import { API_ERROR_CODES } from '../types/api.js';
import { AppError } from './AppError.js';

const MOBILE_E164_LIKE_PATTERN = /^\+?[1-9]\d{6,14}$/;

/**
 * Normalizes a mobile number by trimming, removing formatting characters,
 * and validating basic length/digit structure.
 */
export function normalizeMobileNumber(rawMobile: string): string {
  const stripped = rawMobile.trim().replace(/[\s\-().]/g, '');
  const normalized = stripped.startsWith('00') ? `+${stripped.slice(2)}` : stripped;

  if (!MOBILE_E164_LIKE_PATTERN.test(normalized)) {
    throw new AppError('Invalid mobile number format.', 400, API_ERROR_CODES.BAD_REQUEST);
  }

  return normalized;
}
