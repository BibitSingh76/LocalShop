import type { ClientSession } from 'mongoose';
import { env } from '../config/env.js';
import type { OtpPurpose } from '../models/OtpRecord.js';
import {
  createOtpChallenge,
  findLatestActiveOtpMeta,
  invalidateActiveOtpChallenges,
  verifyAndConsumeOtpChallenge,
  type OtpVerificationResult,
} from '../repositories/otpRepository.js';
import { findUserByMobile } from '../repositories/userRepository.js';
import { API_ERROR_CODES } from '../types/api.js';
import type { OtpDispatchResponseDto, UserRole } from '../types/auth.js';
import { AppError } from '../utils/AppError.js';
import { normalizeMobileNumber } from '../utils/mobile.js';
import { generateNumericOtp, hashOtp, verifyOtpHash } from '../utils/otp.js';
import { smsService as defaultSmsService, type SmsService } from './smsService.js';

export interface RequestOtpInput {
  mobile: string;
  role: UserRole;
}

export interface VerifyOtpInput {
  mobile: string;
  otp: string;
  role: UserRole;
  session?: ClientSession;
}

export interface OtpServiceConfig {
  otpExpiresInSeconds: number;
  otpResendCooldownSeconds: number;
  otpMaxAttempts: number;
}

export interface OtpServiceDeps {
  findUserByMobile: typeof findUserByMobile;
  findLatestActiveOtpMeta: typeof findLatestActiveOtpMeta;
  createOtpChallenge: typeof createOtpChallenge;
  invalidateActiveOtpChallenges: typeof invalidateActiveOtpChallenges;
  verifyAndConsumeOtpChallenge: typeof verifyAndConsumeOtpChallenge;
  generateNumericOtp: typeof generateNumericOtp;
  hashOtp: typeof hashOtp;
  verifyOtpHash: typeof verifyOtpHash;
  smsService: SmsService;
  config: OtpServiceConfig;
  now: () => Date;
}

export interface OtpService {
  requestOtp(input: RequestOtpInput): Promise<OtpDispatchResponseDto>;
  verifyOtpChallenge(input: VerifyOtpInput): Promise<OtpVerificationResult>;
  verifyOtp(input: VerifyOtpInput): Promise<{ challengeId: string; mobile: string; purpose: OtpPurpose }>;
}

const ROLE_TO_OTP_PURPOSE: Record<UserRole, OtpPurpose> = {
  CUSTOMER: 'CUSTOMER_AUTH',
  SHOPKEEPER: 'SHOPKEEPER_AUTH',
  RIDER: 'RIDER_AUTH',
};

/**
 * Maps an authentication role to its isolated OTP purpose channel.
 */
export function roleToOtpPurpose(role: UserRole): OtpPurpose {
  return ROLE_TO_OTP_PURPOSE[role];
}

/**
 * Maps a non-verified OTP verification outcome into an AppError.
 */
export function assertOtpVerified(
  result: OtpVerificationResult,
): Extract<OtpVerificationResult, { status: 'VERIFIED' }> {
  if (result.status === 'VERIFIED') {
    return result;
  }

  if (result.status === 'MAX_ATTEMPTS_EXCEEDED') {
    throw new AppError(
      'Maximum OTP verification attempts exceeded. Please request a new OTP.',
      429,
      API_ERROR_CODES.TOO_MANY_REQUESTS,
    );
  }

  if (result.status === 'INVALID_OTP') {
    throw new AppError('Invalid OTP code.', 401, API_ERROR_CODES.UNAUTHORIZED);
  }

  throw new AppError('Invalid or expired OTP.', 401, API_ERROR_CODES.UNAUTHORIZED);
}

const defaultDeps: OtpServiceDeps = {
  findUserByMobile,
  findLatestActiveOtpMeta,
  createOtpChallenge,
  invalidateActiveOtpChallenges,
  verifyAndConsumeOtpChallenge,
  generateNumericOtp,
  hashOtp,
  verifyOtpHash,
  smsService: defaultSmsService,
  config: {
    otpExpiresInSeconds: env.otpExpiresInSeconds,
    otpResendCooldownSeconds: env.otpResendCooldownSeconds,
    otpMaxAttempts: env.otpMaxAttempts,
  },
  now: () => new Date(),
};

/**
 * Creates an OTP service encapsulating generation, hashing, cooldown, expiry, and verification.
 */
export function createOtpService(overrides: Partial<OtpServiceDeps> = {}): OtpService {
  const deps: OtpServiceDeps = { ...defaultDeps, ...overrides };

  return {
    async requestOtp({ mobile: rawMobile, role }: RequestOtpInput): Promise<OtpDispatchResponseDto> {
      const mobile = normalizeMobileNumber(rawMobile);
      const purpose = roleToOtpPurpose(role);
      const currentTime = deps.now();

      const dispatchResponse: OtpDispatchResponseDto = {
        mobile,
        role,
        expiresInSeconds: deps.config.otpExpiresInSeconds,
        resendCooldownSeconds: deps.config.otpResendCooldownSeconds,
      };

      const existingUser = await deps.findUserByMobile(mobile);

      if (role === 'SHOPKEEPER' || role === 'RIDER') {
        const isEligibleStaff =
          existingUser !== null &&
          existingUser.role === role &&
          existingUser.isActive &&
          existingUser.status === 'ACTIVE';

        if (!isEligibleStaff) {
          // Return generic dispatch response without creating OTP or revealing staff status.
          return dispatchResponse;
        }
      } else if (
        existingUser !== null &&
        (existingUser.role !== 'CUSTOMER' || !existingUser.isActive || existingUser.status !== 'ACTIVE')
      ) {
        // Prevent customer OTP flow from targeting staff or inactive accounts without enumeration.
        return dispatchResponse;
      }

      const activeMeta = await deps.findLatestActiveOtpMeta(mobile, purpose, currentTime);
      if (activeMeta && activeMeta.resendAvailableAt > currentTime) {
        throw new AppError(
          'Please wait before requesting another OTP.',
          429,
          API_ERROR_CODES.TOO_MANY_REQUESTS,
        );
      }

      const otp = deps.generateNumericOtp();
      const otpHash = deps.hashOtp(mobile, otp);
      const expiresAt = new Date(currentTime.getTime() + deps.config.otpExpiresInSeconds * 1000);
      const resendAvailableAt = new Date(
        currentTime.getTime() + deps.config.otpResendCooldownSeconds * 1000,
      );

      await deps.createOtpChallenge(
        {
          mobile,
          purpose,
          otpHash,
          expiresAt,
          resendAvailableAt,
          maxAttempts: deps.config.otpMaxAttempts,
        },
        currentTime,
      );

      try {
        await deps.smsService.sendOtpSms({
          to: mobile,
          purpose,
          otp,
          expiresInSeconds: deps.config.otpExpiresInSeconds,
        });
      } catch (error) {
        await deps.invalidateActiveOtpChallenges(mobile, purpose, deps.now());
        if (error instanceof AppError) {
          throw error;
        }
        throw new AppError(
          'Unable to dispatch OTP at this time.',
          503,
          API_ERROR_CODES.SERVICE_UNAVAILABLE,
        );
      }

      return dispatchResponse;
    },

    async verifyOtpChallenge({
      mobile: rawMobile,
      otp,
      role,
      session,
    }: VerifyOtpInput): Promise<OtpVerificationResult> {
      const mobile = normalizeMobileNumber(rawMobile);
      const purpose = roleToOtpPurpose(role);
      const currentTime = deps.now();

      return deps.verifyAndConsumeOtpChallenge({
        mobile,
        purpose,
        verifyHash: (expectedHash: string) => deps.verifyOtpHash(mobile, otp, expectedHash),
        now: currentTime,
        session,
      });
    },

    async verifyOtp(input: VerifyOtpInput) {
      const result = await this.verifyOtpChallenge(input);
      const verified = assertOtpVerified(result);
      return {
        challengeId: verified.challengeId,
        mobile: verified.mobile,
        purpose: verified.purpose,
      };
    },
  };
}

export const otpService: OtpService = createOtpService();
