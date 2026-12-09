import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { loadEnvConfig } from '../src/config/env.js';
import type { ClientSession } from 'mongoose';
import type { OtpPurpose } from '../src/models/OtpRecord.js';
import type { UserAccountStatus } from '../src/models/User.js';
import type {
  CreateOtpChallengeInput,
  OtpChallengeMeta,
  OtpVerificationResult,
  VerifyAndConsumeOtpInput,
} from '../src/repositories/otpRepository.js';
import type {
  CreateSessionInput,
  RotateSessionInput,
  SessionRotationResult,
  SessionSummary,
} from '../src/repositories/sessionRepository.js';
import type { CreateCustomerInput, UserRecord } from '../src/repositories/userRepository.js';
import { createAuthService } from '../src/services/authService.js';
import { createOtpService } from '../src/services/otpService.js';
import {
  createSmsService,
  DevelopmentSmsAdapter,
  DevOtpOutboxSmsAdapter,
  selectDefaultSmsProvider,
  UnconfiguredSmsProvider,
  type SmsProvider,
} from '../src/services/smsService.js';
import type { UserRole } from '../src/types/auth.js';
import { AppError } from '../src/utils/AppError.js';
import { normalizeMobileNumber } from '../src/utils/mobile.js';
import { hashOtp, verifyOtpHash } from '../src/utils/otp.js';
import {
  hashRefreshToken,
  parseDurationToMs,
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
} from '../src/utils/token.js';

interface StoredOtp {
  id: string;
  mobile: string;
  purpose: OtpPurpose;
  otpHash: string;
  expiresAt: Date;
  resendAvailableAt: Date;
  maxAttempts: number;
  attempts: number;
  consumedAt: Date | null;
  invalidatedAt: Date | null;
  createdAt: Date;
}

interface StoredSession {
  id: string;
  userId: string;
  tokenHash: string;
  tokenFamily: string;
  expiresAt: Date;
  revokedAt: Date | null;
  replacedByTokenHash: string | null;
  userAgent?: string;
  ipAddress?: string;
  createdAt: Date;
  updatedAt: Date;
}

function createAuthTestHarness(options?: {
  initialUsers?: Array<{ mobile: string; role: UserRole; isActive?: boolean; status?: UserAccountStatus; name?: string }>;
  smsProvider?: SmsProvider;
  fixedOtp?: string;
}) {
  let currentTime = new Date('2026-12-09T10:00:00.000Z');
  let idSeq = 1;
  const users = new Map<string, UserRecord>();
  const otps: StoredOtp[] = [];
  const sessions = new Map<string, StoredSession>();
  const dispatchedSms: Array<{ to: string; purpose: OtpPurpose; message: string }> = [];

  for (const seed of options?.initialUsers ?? []) {
    const id = `${String(idSeq++).padStart(24, '0')}`;
    const mobile = normalizeMobileNumber(seed.mobile);
    users.set(id, {
      id,
      mobile,
      role: seed.role,
      status: seed.status ?? 'ACTIVE',
      isActive: seed.isActive ?? true,
      ...(seed.name ? { name: seed.name } : {}),
      createdAt: currentTime,
      updatedAt: currentTime,
    });
  }

  const smsProvider: SmsProvider = options?.smsProvider ?? {
    name: 'test-capture-sms',
    async sendSms(payload) {
      dispatchedSms.push({ to: payload.to, purpose: payload.purpose, message: payload.message });
      return { delivered: true, simulated: false, provider: 'test-capture-sms', messageId: `msg-${dispatchedSms.length}` };
    },
  };

  const smsService = createSmsService(smsProvider);

  const findUserById = async (userId: string): Promise<UserRecord | null> => {
    const user = users.get(userId);
    return user ? { ...user } : null;
  };

  const findUserByMobile = async (rawMobile: string): Promise<UserRecord | null> => {
    const mobile = normalizeMobileNumber(rawMobile);
    for (const user of users.values()) {
      if (user.mobile === mobile) {
        return { ...user };
      }
    }
    return null;
  };

  const findOrCreateCustomerAccount = async ({
    mobile: rawMobile,
    name,
  }: CreateCustomerInput): Promise<{ user: UserRecord; created: boolean }> => {
    const mobile = normalizeMobileNumber(rawMobile);
    const existing = await findUserByMobile(mobile);
    if (existing) {
      return { user: existing, created: false };
    }
    const id = `${String(idSeq++).padStart(24, '0')}`;
    const created: UserRecord = {
      id,
      mobile,
      role: 'CUSTOMER',
      status: 'ACTIVE',
      isActive: true,
      ...(name ? { name } : {}),
      createdAt: currentTime,
      updatedAt: currentTime,
    };
    users.set(id, created);
    return { user: { ...created }, created: true };
  };

  const updateUserLastLoginAt = async (userId: string, ts: Date = currentTime): Promise<UserRecord | null> => {
    const existing = users.get(userId);
    if (!existing) {
      return null;
    }
    const updated: UserRecord = { ...existing, lastLoginAt: ts, updatedAt: ts };
    users.set(userId, updated);
    return { ...updated };
  };

  const findLatestActiveOtpMeta = async (
    rawMobile: string,
    purpose: OtpPurpose,
    now: Date = currentTime,
  ): Promise<OtpChallengeMeta | null> => {
    const mobile = normalizeMobileNumber(rawMobile);
    const matches = otps.filter(
      (o) =>
        o.mobile === mobile &&
        o.purpose === purpose &&
        o.consumedAt === null &&
        o.invalidatedAt === null &&
        o.expiresAt > now,
    );
    const latest = matches.at(-1);
    if (!latest) {
      return null;
    }
    return {
      id: latest.id,
      mobile: latest.mobile,
      purpose: latest.purpose,
      expiresAt: latest.expiresAt,
      attempts: latest.attempts,
      maxAttempts: latest.maxAttempts,
      resendAvailableAt: latest.resendAvailableAt,
    };
  };

  const invalidateActiveOtpChallenges = async (
    rawMobile: string,
    purpose: OtpPurpose,
    now: Date = currentTime,
  ): Promise<number> => {
    const mobile = normalizeMobileNumber(rawMobile);
    let count = 0;
    for (const record of otps) {
      if (
        record.mobile === mobile &&
        record.purpose === purpose &&
        record.consumedAt === null &&
        record.invalidatedAt === null
      ) {
        record.invalidatedAt = now;
        count += 1;
      }
    }
    return count;
  };

  const createOtpChallenge = async (
    input: CreateOtpChallengeInput,
    now: Date = currentTime,
  ): Promise<OtpChallengeMeta> => {
    const mobile = normalizeMobileNumber(input.mobile);
    await invalidateActiveOtpChallenges(mobile, input.purpose, now);
    const record: StoredOtp = {
      id: `otp-${otps.length + 1}`,
      mobile,
      purpose: input.purpose,
      otpHash: input.otpHash,
      expiresAt: input.expiresAt,
      resendAvailableAt: input.resendAvailableAt,
      maxAttempts: input.maxAttempts,
      attempts: 0,
      consumedAt: null,
      invalidatedAt: null,
      createdAt: now,
    };
    otps.push(record);
    return {
      id: record.id,
      mobile: record.mobile,
      purpose: record.purpose,
      expiresAt: record.expiresAt,
      attempts: record.attempts,
      maxAttempts: record.maxAttempts,
      resendAvailableAt: record.resendAvailableAt,
    };
  };

  const verifyAndConsumeOtpChallenge = async ({
    mobile: rawMobile,
    purpose,
    verifyHash,
    now = currentTime,
  }: VerifyAndConsumeOtpInput): Promise<OtpVerificationResult> => {
    const mobile = normalizeMobileNumber(rawMobile);
    const challenge = otps
      .filter(
        (o) =>
          o.mobile === mobile &&
          o.purpose === purpose &&
          o.consumedAt === null &&
          o.invalidatedAt === null &&
          o.expiresAt > now,
      )
      .at(-1);

    if (!challenge) {
      return { status: 'NOT_FOUND_OR_EXPIRED' };
    }

    if (challenge.attempts >= challenge.maxAttempts) {
      challenge.invalidatedAt = now;
      return { status: 'MAX_ATTEMPTS_EXCEEDED' };
    }

    if (!verifyHash(challenge.otpHash)) {
      challenge.attempts += 1;
      if (challenge.attempts >= challenge.maxAttempts) {
        challenge.invalidatedAt = now;
        return { status: 'MAX_ATTEMPTS_EXCEEDED' };
      }
      return {
        status: 'INVALID_OTP',
        attemptsRemaining: challenge.maxAttempts - challenge.attempts,
      };
    }

    challenge.consumedAt = now;
    return {
      status: 'VERIFIED',
      challengeId: challenge.id,
      mobile: challenge.mobile,
      purpose: challenge.purpose,
    };
  };

  const allocateSessionId = (): string => `${String(idSeq++).padStart(24, '0')}`;

  const toSummary = (s: StoredSession): SessionSummary => ({
    id: s.id,
    userId: s.userId,
    tokenFamily: s.tokenFamily,
    expiresAt: s.expiresAt,
    revokedAt: s.revokedAt,
    ...(s.userAgent ? { userAgent: s.userAgent } : {}),
    ...(s.ipAddress ? { ipAddress: s.ipAddress } : {}),
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
  });

  const createRefreshSession = async (input: CreateSessionInput): Promise<SessionSummary> => {
    const id = input.id ?? allocateSessionId();
    const stored: StoredSession = {
      id,
      userId: input.userId,
      tokenHash: input.tokenHash,
      tokenFamily: input.tokenFamily,
      expiresAt: input.expiresAt,
      revokedAt: null,
      replacedByTokenHash: null,
      userAgent: input.userAgent,
      ipAddress: input.ipAddress,
      createdAt: currentTime,
      updatedAt: currentTime,
    };
    sessions.set(id, stored);
    return toSummary(stored);
  };

  const revokeTokenFamily = async (tokenFamily: string, now: Date = currentTime): Promise<number> => {
    let count = 0;
    for (const s of sessions.values()) {
      if (s.tokenFamily === tokenFamily && s.revokedAt === null) {
        s.revokedAt = now;
        count += 1;
      }
    }
    return count;
  };

  const rotateRefreshSession = async ({
    currentTokenHash,
    newSessionId,
    newTokenHash,
    newExpiresAt,
    userAgent,
    ipAddress,
    now = currentTime,
  }: RotateSessionInput): Promise<SessionRotationResult> => {
    let existing: StoredSession | undefined;
    for (const s of sessions.values()) {
      if (s.tokenHash === currentTokenHash) {
        existing = s;
        break;
      }
    }
    if (!existing) {
      return { status: 'NOT_FOUND' };
    }
    if (existing.revokedAt !== null) {
      await revokeTokenFamily(existing.tokenFamily, now);
      return { status: 'REUSE_DETECTED', userId: existing.userId, tokenFamily: existing.tokenFamily };
    }
    if (existing.expiresAt <= now) {
      return { status: 'EXPIRED' };
    }
    existing.revokedAt = now;
    existing.replacedByTokenHash = newTokenHash;
    const next = await createRefreshSession({
      id: newSessionId,
      userId: existing.userId,
      tokenHash: newTokenHash,
      tokenFamily: existing.tokenFamily,
      expiresAt: newExpiresAt,
      userAgent,
      ipAddress,
    });
    return { status: 'ROTATED', session: next };
  };

  const revokeSessionByTokenHash = async (tokenHash: string, now: Date = currentTime): Promise<boolean> => {
    for (const s of sessions.values()) {
      if (s.tokenHash === tokenHash && s.revokedAt === null) {
        s.revokedAt = now;
        return true;
      }
    }
    return false;
  };

  const revokeAllUserSessions = async (userId: string, now: Date = currentTime): Promise<number> => {
    let count = 0;
    for (const s of sessions.values()) {
      if (s.userId === userId && s.revokedAt === null) {
        s.revokedAt = now;
        count += 1;
      }
    }
    return count;
  };

  // Transactional snapshot runner verifying rollback on thrown errors and commit on return.
  const runInTransaction = async <T>(work: (session: ClientSession) => Promise<T>): Promise<T> => {
    const userSnap = new Map(Array.from(users.entries()).map(([k, v]) => [k, { ...v }]));
    const otpSnap = otps.map((o) => ({ ...o }));
    const sessionSnap = new Map(Array.from(sessions.entries()).map(([k, v]) => [k, { ...v }]));
    try {
      return await work({} as ClientSession);
    } catch (error) {
      users.clear();
      for (const [k, v] of userSnap.entries()) users.set(k, v);
      otps.splice(0, otps.length, ...otpSnap);
      sessions.clear();
      for (const [k, v] of sessionSnap.entries()) sessions.set(k, v);
      throw error;
    }
  };

  const otpService = createOtpService({
    findUserByMobile,
    findLatestActiveOtpMeta,
    createOtpChallenge,
    invalidateActiveOtpChallenges,
    verifyAndConsumeOtpChallenge,
    generateNumericOtp: () => options?.fixedOtp ?? '482913',
    hashOtp,
    verifyOtpHash,
    smsService,
    config: {
      otpExpiresInSeconds: 300,
      otpResendCooldownSeconds: 60,
      otpMaxAttempts: 3,
    },
    now: () => currentTime,
  });

  const authService = createAuthService({
    otpService,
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
    runInTransaction,
    jwtRefreshExpiresIn: '7d',
    now: () => currentTime,
  });

  return {
    authService,
    otpService,
    users,
    otps,
    sessions,
    dispatchedSms,
    advanceSeconds(seconds: number) {
      currentTime = new Date(currentTime.getTime() + seconds * 1000);
    },
  };
}

describe('smsService unit tests', () => {
  it('simulates in non-production without pretending delivered=true', async () => {
    const devSms = createSmsService(new DevelopmentSmsAdapter());
    const receipt = await devSms.sendOtpSms({
      to: '+919876543210',
      purpose: 'CUSTOMER_AUTH',
      otp: '123456',
      expiresInSeconds: 300,
    });
    assert.equal(receipt.delivered, false);
    assert.equal(receipt.simulated, true);
  });

  it('fails safely with 503 when unconfigured in production or when provider throws', async () => {
    const unconfigured = createSmsService(new UnconfiguredSmsProvider());
    await assert.rejects(
      () =>
        unconfigured.sendOtpSms({
          to: '+919876543210',
          purpose: 'CUSTOMER_AUTH',
          otp: '123456',
          expiresInSeconds: 300,
        }),
      (err: unknown) => err instanceof AppError && err.statusCode === 503 && err.code === 'SERVICE_UNAVAILABLE',
    );

    const failingProvider: SmsProvider = {
      name: 'broken',
      async sendSms() {
        throw new Error('Upstream API key secret123 failed');
      },
    };
    const failingService = createSmsService(failingProvider);
    await assert.rejects(
      () =>
        failingService.sendOtpSms({
          to: '+919876543210',
          purpose: 'CUSTOMER_AUTH',
          otp: '123456',
          expiresInSeconds: 300,
        }),
      (err: unknown) =>
        err instanceof AppError &&
        err.statusCode === 503 &&
        !err.message.includes('secret123'),
    );
  });

  it('loads DEV_OTP_OUTBOX with default false, allows true in development, and rejects production', () => {
    const baseDevEnv: NodeJS.ProcessEnv = {
      NODE_ENV: 'development',
    };
    const defaultDevConfig = loadEnvConfig(baseDevEnv);
    assert.equal(defaultDevConfig.devOtpOutbox, false);

    const enabledDevConfig = loadEnvConfig({
      ...baseDevEnv,
      DEV_OTP_OUTBOX: 'true',
    });
    assert.equal(enabledDevConfig.devOtpOutbox, true);

    assert.throws(
      () =>
        loadEnvConfig({
          ...baseDevEnv,
          DEV_OTP_OUTBOX: 'yes',
        }),
      /Invalid DEV_OTP_OUTBOX "yes"\. Expected "true" or "false"\./,
    );

    assert.throws(
      () =>
        loadEnvConfig({
          NODE_ENV: 'production',
          PORT: '5000',
          FRONTEND_URL: 'https://shop.example.com',
          MONGODB_URI: 'mongodb+srv://user:pass@cluster.example.net/localshop',
          JWT_ACCESS_SECRET: 'prod-access-secret-value-at-least-32-chars',
          JWT_REFRESH_SECRET: 'prod-refresh-secret-value-at-least-32-chars',
          OTP_HMAC_SECRET: 'prod-otp-hmac-secret-value-at-least-32-chars',
          COOKIE_SECURE: 'true',
          DEV_OTP_OUTBOX: 'true',
        }),
      /DEV_OTP_OUTBOX cannot be enabled when NODE_ENV is production/,
    );
  });

  it('selects DevOtpOutboxSmsAdapter only when development and DEV_OTP_OUTBOX=true', () => {
    assert.ok(
      selectDefaultSmsProvider({ nodeEnv: 'development', devOtpOutbox: true }) instanceof
        DevOtpOutboxSmsAdapter,
    );
    assert.ok(
      selectDefaultSmsProvider({ nodeEnv: 'development', devOtpOutbox: false }) instanceof
        DevelopmentSmsAdapter,
    );
    assert.ok(
      selectDefaultSmsProvider({ nodeEnv: 'test', devOtpOutbox: true }) instanceof
        DevelopmentSmsAdapter,
    );
    assert.ok(
      selectDefaultSmsProvider({ nodeEnv: 'production', devOtpOutbox: false }) instanceof
        UnconfiguredSmsProvider,
    );
  });

  it('writes and atomically overwrites dev-otp-outbox.json when enabled in development without logging OTPs', async () => {
    const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'localshop-outbox-'));
    const outboxFilePath = path.join(tempRoot, 'nested-logs', 'dev-otp-outbox.json');
    const fixedNow = new Date('2026-01-01T00:00:00.000Z');
    const capturedConsole: string[] = [];
    const origLog = console.log;
    const origInfo = console.info;
    const origWarn = console.warn;
    const origError = console.error;
    console.log = (...args: unknown[]) => capturedConsole.push(args.map(String).join(' '));
    console.info = (...args: unknown[]) => capturedConsole.push(args.map(String).join(' '));
    console.warn = (...args: unknown[]) => capturedConsole.push(args.map(String).join(' '));
    console.error = (...args: unknown[]) => capturedConsole.push(args.map(String).join(' '));

    try {
      const adapter = new DevOtpOutboxSmsAdapter({
        outboxFilePath,
        getRuntimeConfig: () => ({ nodeEnv: 'development', devOtpOutbox: true }),
        now: () => fixedNow,
      });
      const service = createSmsService(adapter);

      const firstReceipt = await service.sendOtpSms({
        to: '+919876543210',
        purpose: 'CUSTOMER_AUTH',
        otp: '112233',
        expiresInSeconds: 300,
      });
      assert.equal(firstReceipt.delivered, false);
      assert.equal(firstReceipt.simulated, true);

      const secondReceipt = await service.sendOtpSms({
        to: '+919876543211',
        purpose: 'STAFF_AUTH',
        otp: '654321',
        expiresInSeconds: 180,
      });
      assert.equal(secondReceipt.delivered, false);
      assert.equal(secondReceipt.simulated, true);

      const filesInDir = await fs.readdir(path.dirname(outboxFilePath));
      assert.deepEqual(filesInDir, ['dev-otp-outbox.json']);

      const raw = await fs.readFile(outboxFilePath, 'utf8');
      const parsed = JSON.parse(raw) as {
        mobile: string;
        purpose: string;
        otp: string;
        expiresAt: string;
      };
      assert.deepEqual(parsed, {
        mobile: '+919876543211',
        purpose: 'STAFF_AUTH',
        otp: '654321',
        expiresAt: '2026-01-01T00:03:00.000Z',
      });

      const hashed = hashOtp('+919876543211', parsed.otp);
      assert.equal(verifyOtpHash('+919876543211', '654321', hashed), true);
      assert.equal(verifyOtpHash('+919876543211', '112233', hashed), false);

      const combinedLogs = capturedConsole.join('\n');
      assert.equal(combinedLogs.includes('112233'), false);
      assert.equal(combinedLogs.includes('654321'), false);
    } finally {
      console.log = origLog;
      console.info = origInfo;
      console.warn = origWarn;
      console.error = origError;
      await fs.rm(tempRoot, { recursive: true, force: true });
    }
  });

  it('refuses to write dev-otp-outbox.json when disabled or in production', async () => {
    const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'localshop-outbox-disabled-'));
    const outboxFilePath = path.join(tempRoot, 'logs', 'dev-otp-outbox.json');

    try {
      const disabledAdapter = createSmsService(
        new DevOtpOutboxSmsAdapter({
          outboxFilePath,
          getRuntimeConfig: () => ({ nodeEnv: 'development', devOtpOutbox: false }),
        }),
      );

      await assert.rejects(
        () =>
          disabledAdapter.sendOtpSms({
            to: '+919876543210',
            purpose: 'CUSTOMER_AUTH',
            otp: '123456',
            expiresInSeconds: 300,
          }),
        (err: unknown) => err instanceof AppError && err.statusCode === 503,
      );

      const prodAdapter = createSmsService(
        new DevOtpOutboxSmsAdapter({
          outboxFilePath,
          getRuntimeConfig: () => ({ nodeEnv: 'production', devOtpOutbox: true }),
        }),
      );

      await assert.rejects(
        () =>
          prodAdapter.sendOtpSms({
            to: '+919876543210',
            purpose: 'CUSTOMER_AUTH',
            otp: '123456',
            expiresInSeconds: 300,
          }),
        (err: unknown) => err instanceof AppError && err.statusCode === 503,
      );

      await assert.rejects(() => fs.access(outboxFilePath));
    } finally {
      await fs.rm(tempRoot, { recursive: true, force: true });
    }
  });
});

describe('otpService and authService unit tests', () => {
  it('allows new CUSTOMER account creation on OTP verification and updates lastLoginAt', async () => {
    const h = createAuthTestHarness({ fixedOtp: '739104' });

    const dispatch = await h.authService.requestOtp({ mobile: '+91 98765-43210', role: 'CUSTOMER' });
    assert.equal(dispatch.mobile, '+919876543210');
    assert.equal(dispatch.role, 'CUSTOMER');
    assert.equal(h.otps.length, 1);
    assert.notEqual(h.otps[0].otpHash, '739104');

    const auth = await h.authService.authenticateWithOtp({
      mobile: '+919876543210',
      otp: '739104',
      role: 'CUSTOMER',
      clientMeta: { userAgent: 'VitestBrowser', ipAddress: '127.0.0.1' },
    });

    assert.equal(auth.user.role, 'CUSTOMER');
    assert.equal(auth.user.mobile, '+919876543210');
    assert.equal(h.users.size, 1);
    const createdUser = Array.from(h.users.values())[0];
    assert.ok(createdUser.lastLoginAt instanceof Date);
    assert.equal(h.sessions.size, 1);
    const storedSession = Array.from(h.sessions.values())[0];
    assert.notEqual(storedSession.tokenHash, auth.tokens.refreshToken);
  });

  it('enforces OTP purpose isolation across CUSTOMER, SHOPKEEPER, and RIDER', async () => {
    const h = createAuthTestHarness({
      fixedOtp: '654321',
      initialUsers: [
        { mobile: '+919000000001', role: 'SHOPKEEPER' },
        { mobile: '+919000000002', role: 'RIDER' },
      ],
    });

    await h.authService.requestOtp({ mobile: '+919876543210', role: 'CUSTOMER' });
    await assert.rejects(
      () =>
        h.authService.authenticateWithOtp({
          mobile: '+919876543210',
          otp: '654321',
          role: 'SHOPKEEPER',
        }),
      (err: unknown) => err instanceof AppError && err.statusCode === 401,
    );

    await h.authService.requestOtp({ mobile: '+919000000001', role: 'SHOPKEEPER' });
    await assert.rejects(
      () =>
        h.authService.authenticateWithOtp({
          mobile: '+919000000001',
          otp: '654321',
          role: 'RIDER',
        }),
      (err: unknown) => err instanceof AppError && err.statusCode === 401,
    );
  });

  it('restricts SHOPKEEPER and RIDER to pre-registered accounts without enumerating staff mobiles', async () => {
    const h = createAuthTestHarness({
      fixedOtp: '112233',
      initialUsers: [
        { mobile: '+919000000001', role: 'SHOPKEEPER' },
        { mobile: '+919000000002', role: 'RIDER' },
      ],
    });

    // Unregistered mobile requesting SHOPKEEPER or RIDER returns identical dispatch response without issuing OTP or SMS
    const unknownShopkeeper = await h.authService.requestOtp({
      mobile: '+919999999999',
      role: 'SHOPKEEPER',
    });
    const validShopkeeper = await h.authService.requestOtp({
      mobile: '+919000000001',
      role: 'SHOPKEEPER',
    });
    assert.deepEqual(
      { ...unknownShopkeeper, mobile: 'same' },
      { ...validShopkeeper, mobile: 'same' },
    );
    assert.equal(h.dispatchedSms.length, 1);
    assert.equal(h.otps.length, 1);

    // Customer OTP flow targeting a pre-registered SHOPKEEPER mobile must NOT create a customer OTP or log in staff
    const customerOnStaff = await h.authService.requestOtp({
      mobile: '+919000000001',
      role: 'CUSTOMER',
    });
    assert.equal(customerOnStaff.role, 'CUSTOMER');
    assert.equal(h.dispatchedSms.length, 1);

    // Pre-registered RIDER succeeds on RIDER channel
    await h.authService.requestOtp({ mobile: '+919000000002', role: 'RIDER' });
    const riderAuth = await h.authService.authenticateWithOtp({
      mobile: '+919000000002',
      otp: '112233',
      role: 'RIDER',
    });
    assert.equal(riderAuth.user.role, 'RIDER');
    assert.equal(h.users.size, 2);
  });

  it('enforces OTP resend cooldown, expiry, max attempts, and prevents OTP replay', async () => {
    const h = createAuthTestHarness({ fixedOtp: '223344' });

    await h.authService.requestOtp({ mobile: '+919876543210', role: 'CUSTOMER' });
    await assert.rejects(
      () => h.authService.requestOtp({ mobile: '+919876543210', role: 'CUSTOMER' }),
      (err: unknown) => err instanceof AppError && err.statusCode === 429 && err.code === 'TOO_MANY_REQUESTS',
    );

    // Exceed max attempts (3)
    await assert.rejects(
      () => h.authService.authenticateWithOtp({ mobile: '+919876543210', otp: '000000', role: 'CUSTOMER' }),
      (err: unknown) => err instanceof AppError && err.statusCode === 401,
    );
    await assert.rejects(
      () => h.authService.authenticateWithOtp({ mobile: '+919876543210', otp: '000000', role: 'CUSTOMER' }),
      (err: unknown) => err instanceof AppError && err.statusCode === 401,
    );
    await assert.rejects(
      () => h.authService.authenticateWithOtp({ mobile: '+919876543210', otp: '000000', role: 'CUSTOMER' }),
      (err: unknown) => err instanceof AppError && err.statusCode === 429 && err.code === 'TOO_MANY_REQUESTS',
    );
    assert.ok(h.otps[0].invalidatedAt instanceof Date);

    // Request fresh OTP after cooldown and verify replay fails
    h.advanceSeconds(65);
    await h.authService.requestOtp({ mobile: '+919876543210', role: 'CUSTOMER' });
    await h.authService.authenticateWithOtp({
      mobile: '+919876543210',
      otp: '223344',
      role: 'CUSTOMER',
    });
    await assert.rejects(
      () => h.authService.authenticateWithOtp({ mobile: '+919876543210', otp: '223344', role: 'CUSTOMER' }),
      (err: unknown) => err instanceof AppError && err.statusCode === 401,
    );

    // Expired OTP is rejected
    h.advanceSeconds(65);
    await h.authService.requestOtp({ mobile: '+919876543210', role: 'CUSTOMER' });
    h.advanceSeconds(305);
    await assert.rejects(
      () => h.authService.authenticateWithOtp({ mobile: '+919876543210', otp: '223344', role: 'CUSTOMER' }),
      (err: unknown) => err instanceof AppError && err.statusCode === 401,
    );
  });

  it('invalidates newly created OTP challenge when SMS delivery fails', async () => {
    const h = createAuthTestHarness({
      fixedOtp: '556677',
      smsProvider: {
        name: 'failing-sms',
        async sendSms() {
          throw new Error('Provider timeout');
        },
      },
    });

    await assert.rejects(
      () => h.authService.requestOtp({ mobile: '+919876543210', role: 'CUSTOMER' }),
      (err: unknown) => err instanceof AppError && err.statusCode === 503,
    );
    assert.equal(h.otps.length, 1);
    assert.ok(h.otps[0].invalidatedAt instanceof Date);

    await assert.rejects(
      () => h.authService.authenticateWithOtp({ mobile: '+919876543210', otp: '556677', role: 'CUSTOMER' }),
      (err: unknown) => err instanceof AppError && err.statusCode === 401,
    );
  });

  it('rotates refresh tokens, revokes entire family on reuse, and handles logout / inactive accounts', async () => {
    const h = createAuthTestHarness({ fixedOtp: '998877' });
    await h.authService.requestOtp({ mobile: '+919876543210', role: 'CUSTOMER' });
    const session1 = await h.authService.authenticateWithOtp({
      mobile: '+919876543210',
      otp: '998877',
      role: 'CUSTOMER',
    });

    // Normal rotation succeeds
    const session2 = await h.authService.refreshAuthSession({
      refreshToken: session1.tokens.refreshToken,
    });
    assert.notEqual(session2.tokens.refreshToken, session1.tokens.refreshToken);

    // Reusing old session1 token triggers reuse detection and revokes entire family (including session2)
    await assert.rejects(
      () => h.authService.refreshAuthSession({ refreshToken: session1.tokens.refreshToken }),
      (err: unknown) => err instanceof AppError && err.statusCode === 401,
    );
    await assert.rejects(
      () => h.authService.refreshAuthSession({ refreshToken: session2.tokens.refreshToken }),
      (err: unknown) => err instanceof AppError && err.statusCode === 401,
    );

    // New login + logout current session vs logout all
    h.advanceSeconds(65);
    await h.authService.requestOtp({ mobile: '+919876543210', role: 'CUSTOMER' });
    const sessionA = await h.authService.authenticateWithOtp({
      mobile: '+919876543210',
      otp: '998877',
      role: 'CUSTOMER',
    });
    h.advanceSeconds(65);
    await h.authService.requestOtp({ mobile: '+919876543210', role: 'CUSTOMER' });
    const sessionB = await h.authService.authenticateWithOtp({
      mobile: '+919876543210',
      otp: '998877',
      role: 'CUSTOMER',
    });

    const logoutA = await h.authService.logoutCurrentSession(sessionA.tokens.refreshToken);
    assert.equal(logoutA.revoked, true);
    assert.equal((await h.authService.logoutCurrentSession(undefined)).revoked, false);

    const logoutAll = await h.authService.logoutAllSessions(sessionB.user.id);
    assert.equal(logoutAll.revokedCount, 1);

    // Inactive user fails getAuthenticatedUser, refreshAuthSession, and OTP login
    h.advanceSeconds(65);
    await h.authService.requestOtp({ mobile: '+919876543210', role: 'CUSTOMER' });
    const sessionC = await h.authService.authenticateWithOtp({
      mobile: '+919876543210',
      otp: '998877',
      role: 'CUSTOMER',
    });
    const userRecord = h.users.get(sessionC.user.id)!;
    userRecord.isActive = false;
    userRecord.status = 'SUSPENDED';

    await assert.rejects(
      () => h.authService.getAuthenticatedUser(sessionC.user.id),
      (err: unknown) => err instanceof AppError && err.statusCode === 401,
    );
    await assert.rejects(
      () => h.authService.refreshAuthSession({ refreshToken: sessionC.tokens.refreshToken }),
      (err: unknown) => err instanceof AppError && err.statusCode === 401,
    );
  });

  it('fails safely when transaction runner reports unsupported transactions', async () => {
    const h = createAuthTestHarness({ fixedOtp: '334455' });
    await h.otpService.requestOtp({ mobile: '+919876543210', role: 'CUSTOMER' });

    const brokenTxAuthService = createAuthService({
      otpService: h.otpService,
      runInTransaction: async () => {
        throw new AppError(
          'Database transactions are required for this operation but are not supported by the current deployment.',
          503,
          'SERVICE_UNAVAILABLE',
        );
      },
    });

    await assert.rejects(
      () =>
        brokenTxAuthService.authenticateWithOtp({
          mobile: '+919876543210',
          otp: '334455',
          role: 'CUSTOMER',
        }),
      (err: unknown) => err instanceof AppError && err.statusCode === 503 && err.code === 'SERVICE_UNAVAILABLE',
    );
    assert.equal(h.users.size, 0);
    assert.equal(h.sessions.size, 0);
  });
});
