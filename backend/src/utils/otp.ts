import crypto from 'node:crypto';
import { env } from '../config/env.js';

export const DEFAULT_OTP_LENGTH = 6;

/**
 * Generates a cryptographically secure numeric OTP string of the requested length.
 */
export function generateNumericOtp(length: number = DEFAULT_OTP_LENGTH): string {
  if (!Number.isInteger(length) || length < 4 || length > 10) {
    throw new Error('OTP length must be an integer between 4 and 10.');
  }

  const maxExclusive = 10 ** length;
  return crypto.randomInt(0, maxExclusive).toString().padStart(length, '0');
}

/**
 * Hashes an OTP bound to its mobile identifier using HMAC-SHA256 and the dedicated OTP secret.
 */
export function hashOtp(mobile: string, otp: string): string {
  return crypto.createHmac('sha256', env.otpHmacSecret).update(`${mobile}:${otp}`).digest('hex');
}

/**
 * Verifies a plaintext OTP against a stored HMAC-SHA256 hex digest in constant time.
 */
export function verifyOtpHash(mobile: string, otp: string, expectedHash: string): boolean {
  if (!mobile || !otp || !/^[a-f0-9]{64}$/i.test(expectedHash)) {
    return false;
  }

  const computedBuffer = Buffer.from(hashOtp(mobile, otp), 'hex');
  const expectedBuffer = Buffer.from(expectedHash, 'hex');

  if (computedBuffer.length !== expectedBuffer.length) {
    return false;
  }

  return crypto.timingSafeEqual(computedBuffer, expectedBuffer);
}
