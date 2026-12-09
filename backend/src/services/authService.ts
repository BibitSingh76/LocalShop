import crypto from 'node:crypto';
import mongoose, { type ClientSession } from 'mongoose';
import { env, type JwtDurationString } from '../config/env.js';
import type { OtpVerificationResult } from '../repositories/otpRepository.js';
import {
  allocateSessionId,
  createRefreshSession,
  revokeAllUserSessions,
  revokeSessionByTokenHash,
  revokeTokenFamily,
  rotateRefreshSession,
} from '../repositories/sessionRepository.js';
import {
  findOrCreateCustomerAccount,
  findUserById,
  findUserByMobile,
  updateUserLastLoginAt,
  type UserRecord,
} from '../repositories/userRepository.js';
import { API_ERROR_CODES } from '../types/api.js';
import type {
  AuthenticatedUser,
  OtpDispatchResponseDto,
  UserRole,
} from '../types/auth.js';
import { AppError } from '../utils/AppError.js';
import { normalizeMobileNumber } from '../utils/mobile.js';
import {
  hashRefreshToken,
  parseDurationToMs,
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
} from '../utils/token.js';
import {
  assertOtpVerified,
  otpService as defaultOtpService,
  type OtpService,
} from './otpService.js';

export interface ClientRequestMeta {
  userAgent?: string;
  ipAddress?: string;
}

export interface RequestAuthOtpInput {
  mobile: string;
  role?: UserRole;
}

export interface AuthenticateWithOtpInput {
  mobile: string;
  otp: string;
  role?: UserRole;
  clientMeta?: ClientRequestMeta;
}

export interface RefreshAuthSessionInput {
  refreshToken: string;
  clientMeta?: ClientRequestMeta;
}

export interface IssuedAuthTokens {
  accessToken: string;
  refreshToken: string;
}

export interface AuthSessionResult {
  user: AuthenticatedUser;
  tokens: IssuedAuthTokens;
}

export type TransactionRunner = <T>(work: (session: ClientSession) => Promise<T>) => Promise<T>;

export interface AuthServiceDeps {
  otpService: OtpService;
  findUserById: typeof findUserById;
  findUserByMobile: typeof findUserByMobile;
  findOrCreateCustomerAccount: typeof findOrCreateCustomerAccount;
  updateUserLastLoginAt: typeof updateUserLastLoginAt;
  allocateSessionId: typeof allocateSessionId;
  createRefreshSession: typeof createRefreshSession;
  rotateRefreshSession: typeof rotateRefreshSession;
  revokeSessionByTokenHash: typeof revokeSessionByTokenHash;
  revokeTokenFamily: typeof revokeTokenFamily;
  revokeAllUserSessions: typeof revokeAllUserSessions;
  signAccessToken: typeof signAccessToken;
  signRefreshToken: typeof signRefreshToken;
  verifyRefreshToken: typeof verifyRefreshToken;
  hashRefreshToken: typeof hashRefreshToken;
  parseDurationToMs: typeof parseDurationToMs;
  generateTokenId: () => string;
  runInTransaction: TransactionRunner;
  jwtRefreshExpiresIn: JwtDurationString;
  now: () => Date;
}

export interface AuthService {
  requestOtp(input: RequestAuthOtpInput): Promise<OtpDispatchResponseDto>;
  authenticateWithOtp(input: AuthenticateWithOtpInput): Promise<AuthSessionResult>;
  refreshAuthSession(input: RefreshAuthSessionInput): Promise<AuthSessionResult>;
  logoutCurrentSession(refreshToken?: string): Promise<{ revoked: boolean }>;
  logoutAllSessions(userId: string): Promise<{ revokedCount: number }>;
  getAuthenticatedUser(userId: string): Promise<AuthenticatedUser>;
}

function toAuthenticatedUser(user: UserRecord): AuthenticatedUser {
  return {
    id: user.id,
    mobile: user.mobile,
    role: user.role,
    ...(user.name ? { name: user.name } : {}),
  };
}

function isUserActive(user: UserRecord | null): user is UserRecord {
  return user !== null && user.isActive && user.status === 'ACTIVE';
}

function isUnsupportedTransactionError(error: unknown): boolean {
  const message = error instanceof Error ? error.message.toLowerCase() : '';
  return (
    message.includes('transaction numbers are only allowed on a replica set member') ||
    message.includes('transactions are not supported')
  );
}

/**
 * Executes multi-write operations inside a MongoDB transaction.
 * Fails safely if the connected MongoDB deployment does not support transactions.
 */
export async function runInMongoTransaction<T>(
  work: (session: ClientSession) => Promise<T>,
): Promise<T> {
  const session = await mongoose.startSession();
  try {
    let result!: T;
    await session.withTransaction(async () => {
      result = await work(session);
    });
    return result;
  } catch (error) {
    if (error instanceof AppError) {
      throw error;
    }
    if (isUnsupportedTransactionError(error)) {
      throw new AppError(
        'Database transactions are required for this operation but are not supported by the current deployment.',
        503,
        API_ERROR_CODES.SERVICE_UNAVAILABLE,
      );
    }
    throw error;
  } finally {
    await session.endSession();
  }
}

const defaultDeps: AuthServiceDeps = {
  otpService: defaultOtpService,
  findUserById,
  findUserByMobile,
  findOrCreateCustomerAccount,
  updateUserLastLoginAt,
  allocateSessionId,
  createRefreshSession,
  rotateRefreshSession,
  revokeSessionByTokenHash,
  revokeTokenFamily,
  revokeAllUserSessions,
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
  hashRefreshToken,
  parseDurationToMs,
  generateTokenId: () => crypto.randomUUID(),
  runInTransaction: runInMongoTransaction,
  jwtRefreshExpiresIn: env.jwtRefreshExpiresIn,
  now: () => new Date(),
};

type OtpAuthTxOutcome =
  | { outcome: 'OTP_FAILED'; verification: OtpVerificationResult }
  | { outcome: 'AUTHENTICATED'; user: AuthenticatedUser; tokens: IssuedAuthTokens };

type RefreshTxOutcome =
  | { outcome: 'ROTATED'; user: AuthenticatedUser; tokens: IssuedAuthTokens }
  | { outcome: 'REUSE_DETECTED' }
  | { outcome: 'INACTIVE_USER' }
  | { outcome: 'NOT_FOUND' }
  | { outcome: 'EXPIRED' };

/**
 * Creates the authentication service coordinating OTP verification, JWT issuance,
 * refresh token rotation/reuse detection, and session revocation.
 */
export function createAuthService(overrides: Partial<AuthServiceDeps> = {}): AuthService {
  const deps: AuthServiceDeps = { ...defaultDeps, ...overrides };

  return {
    async requestOtp({ mobile: rawMobile, role }: RequestAuthOtpInput): Promise<OtpDispatchResponseDto> {
      const mobile = normalizeMobileNumber(rawMobile);
      let resolvedRole: UserRole;
      if (role) {
        resolvedRole = role;
      } else {
        const existingUser = await deps.findUserByMobile(mobile);
        resolvedRole = existingUser ? existingUser.role : 'CUSTOMER';
      }

      return deps.otpService.requestOtp({ mobile, role: resolvedRole });
    },

    async authenticateWithOtp({
      mobile: rawMobile,
      otp,
      role,
      clientMeta,
    }: AuthenticateWithOtpInput): Promise<AuthSessionResult> {
      const mobile = normalizeMobileNumber(rawMobile);
      const currentTime = deps.now();

      const txResult = await deps.runInTransaction<OtpAuthTxOutcome>(async (session) => {
        let targetRole: UserRole;
        if (role) {
          targetRole = role;
        } else {
          const existingUser = await deps.findUserByMobile(mobile, session);
          targetRole = existingUser ? existingUser.role : 'CUSTOMER';
        }

        const verification = await deps.otpService.verifyOtpChallenge({
          mobile,
          otp,
          role: targetRole,
          session,
        });

        if (verification.status !== 'VERIFIED') {
          return { outcome: 'OTP_FAILED', verification };
        }

        let resolvedUser: UserRecord | null;
        if (targetRole === 'CUSTOMER') {
          const { user } = await deps.findOrCreateCustomerAccount({ mobile }, session);
          if (user.role !== 'CUSTOMER') {
            throw new AppError('Invalid or expired OTP.', 401, API_ERROR_CODES.UNAUTHORIZED);
          }
          resolvedUser = user;
        } else {
          const staffUser = await deps.findUserByMobile(mobile, session);
          if (!staffUser || staffUser.role !== targetRole) {
            throw new AppError('Invalid or expired OTP.', 401, API_ERROR_CODES.UNAUTHORIZED);
          }
          resolvedUser = staffUser;
        }

        if (!isUserActive(resolvedUser)) {
          throw new AppError('Invalid or expired OTP.', 401, API_ERROR_CODES.UNAUTHORIZED);
        }

        const updatedUser = await deps.updateUserLastLoginAt(resolvedUser.id, currentTime, session);
        const activeUser = updatedUser ?? resolvedUser;

        const sessionId = deps.allocateSessionId();
        const tokenFamily = deps.generateTokenId();
        const jti = deps.generateTokenId();
        const accessToken = deps.signAccessToken({
          userId: activeUser.id,
          role: activeUser.role,
        });
        const refreshToken = deps.signRefreshToken({
          userId: activeUser.id,
          sessionId,
          tokenFamily,
          jti,
        });
        const tokenHash = deps.hashRefreshToken(refreshToken);
        const expiresAt = new Date(
          currentTime.getTime() + deps.parseDurationToMs(deps.jwtRefreshExpiresIn),
        );

        await deps.createRefreshSession(
          {
            id: sessionId,
            userId: activeUser.id,
            tokenHash,
            tokenFamily,
            expiresAt,
            userAgent: clientMeta?.userAgent,
            ipAddress: clientMeta?.ipAddress,
          },
          session,
        );

        return {
          outcome: 'AUTHENTICATED',
          user: toAuthenticatedUser(activeUser),
          tokens: {
            accessToken,
            refreshToken,
          },
        };
      });

      if (txResult.outcome === 'OTP_FAILED') {
        assertOtpVerified(txResult.verification);
        throw new AppError('Invalid or expired OTP.', 401, API_ERROR_CODES.UNAUTHORIZED);
      }

      return {
        user: txResult.user,
        tokens: txResult.tokens,
      };
    },

    async refreshAuthSession({
      refreshToken,
      clientMeta,
    }: RefreshAuthSessionInput): Promise<AuthSessionResult> {
      const claims = deps.verifyRefreshToken(refreshToken);
      const currentTokenHash = deps.hashRefreshToken(refreshToken);
      const currentTime = deps.now();

      const newSessionId = deps.allocateSessionId();
      const newJti = deps.generateTokenId();
      const newRefreshToken = deps.signRefreshToken({
        userId: claims.sub,
        sessionId: newSessionId,
        tokenFamily: claims.tokenFamily,
        jti: newJti,
      });
      const newTokenHash = deps.hashRefreshToken(newRefreshToken);
      const newExpiresAt = new Date(
        currentTime.getTime() + deps.parseDurationToMs(deps.jwtRefreshExpiresIn),
      );

      const txResult = await deps.runInTransaction<RefreshTxOutcome>(async (session) => {
        const user = await deps.findUserById(claims.sub, session);

        if (!isUserActive(user)) {
          await deps.revokeTokenFamily(claims.tokenFamily, currentTime, session);
          return { outcome: 'INACTIVE_USER' };
        }

        const rotation = await deps.rotateRefreshSession({
          currentTokenHash,
          newSessionId,
          newTokenHash,
          newExpiresAt,
          userAgent: clientMeta?.userAgent,
          ipAddress: clientMeta?.ipAddress,
          now: currentTime,
          session,
        });

        if (rotation.status === 'REUSE_DETECTED') {
          return { outcome: 'REUSE_DETECTED' };
        }

        if (rotation.status === 'NOT_FOUND') {
          return { outcome: 'NOT_FOUND' };
        }

        if (rotation.status === 'EXPIRED') {
          return { outcome: 'EXPIRED' };
        }

        if (rotation.session.userId !== user.id) {
          await deps.revokeTokenFamily(claims.tokenFamily, currentTime, session);
          return { outcome: 'REUSE_DETECTED' };
        }

        const accessToken = deps.signAccessToken({
          userId: user.id,
          role: user.role,
        });

        return {
          outcome: 'ROTATED',
          user: toAuthenticatedUser(user),
          tokens: {
            accessToken,
            refreshToken: newRefreshToken,
          },
        };
      });

      if (txResult.outcome === 'REUSE_DETECTED') {
        throw new AppError(
          'Refresh token reuse detected. Please sign in again.',
          401,
          API_ERROR_CODES.UNAUTHORIZED,
        );
      }

      if (txResult.outcome === 'INACTIVE_USER') {
        throw new AppError(
          'Authentication session is inactive.',
          401,
          API_ERROR_CODES.UNAUTHORIZED,
        );
      }

      if (txResult.outcome !== 'ROTATED') {
        throw new AppError(
          'Invalid or expired refresh session.',
          401,
          API_ERROR_CODES.UNAUTHORIZED,
        );
      }

      return {
        user: txResult.user,
        tokens: txResult.tokens,
      };
    },

    async logoutCurrentSession(refreshToken?: string): Promise<{ revoked: boolean }> {
      const trimmed = refreshToken?.trim();
      if (!trimmed) {
        return { revoked: false };
      }

      const tokenHash = deps.hashRefreshToken(trimmed);
      const revoked = await deps.revokeSessionByTokenHash(tokenHash, deps.now());
      return { revoked };
    },

    async logoutAllSessions(userId: string): Promise<{ revokedCount: number }> {
      const revokedCount = await deps.revokeAllUserSessions(userId, deps.now());
      return { revokedCount };
    },

    async getAuthenticatedUser(userId: string): Promise<AuthenticatedUser> {
      const user = await deps.findUserById(userId);
      if (!isUserActive(user)) {
        throw new AppError(
          'Authentication session is inactive.',
          401,
          API_ERROR_CODES.UNAUTHORIZED,
        );
      }

      return toAuthenticatedUser(user);
    },
  };
}

export const authService: AuthService = createAuthService();
