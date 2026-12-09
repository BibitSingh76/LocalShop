import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import type { SmsProvider } from '../src/services/smsService.js';

const TEST_DB_NAME = 'localshop_auth_integration_test';
const TEST_MONGODB_URI = `mongodb://127.0.0.1:27017/${TEST_DB_NAME}?replicaSet=rs0`;

// Force isolated test database and test environment before loading env/database modules.
process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = TEST_MONGODB_URI;

const mongoose = (await import('mongoose')).default;
const { connectDatabase, disconnectDatabase, getDatabaseStatus } = await import(
  '../src/config/database.js'
);
const { UserModel } = await import('../src/models/User.js');
const { OtpRecordModel } = await import('../src/models/OtpRecord.js');
const { RefreshSessionModel } = await import('../src/models/RefreshSession.js');
const {
  createCustomerAccount,
  findUserById,
  findUserByMobile,
} = await import('../src/repositories/userRepository.js');
const { createRefreshSession, allocateSessionId } = await import(
  '../src/repositories/sessionRepository.js'
);
const { createSmsService } = await import('../src/services/smsService.js');
const { createOtpService } = await import('../src/services/otpService.js');
const { createAuthService, runInMongoTransaction } = await import('../src/services/authService.js');
const { AppError } = await import('../src/utils/AppError.js');
const { hashRefreshToken, verifyAccessToken } = await import('../src/utils/token.js');

const TEST_MOBILES = [
  '+19995550101',
  '+19995550102',
  '+19995550103',
  '+19995550104',
  '+19995550105',
  '+19995550106',
  '+19995550107',
] as const;

const createdUserIds: string[] = [];

async function cleanupTestRecords(): Promise<void> {
  const existingTestUsers = await UserModel.find({ mobile: { $in: [...TEST_MOBILES] } })
    .select('_id')
    .lean()
    .exec();

  const allUserIds = new Set<string>(createdUserIds);
  for (const doc of existingTestUsers) {
    allUserIds.add(doc._id.toHexString());
  }

  if (allUserIds.size > 0) {
    const objectIds = Array.from(allUserIds).map((id) => new mongoose.Types.ObjectId(id));
    await RefreshSessionModel.deleteMany({ userId: { $in: objectIds } }).exec();
  }

  await OtpRecordModel.deleteMany({ mobile: { $in: [...TEST_MOBILES] } }).exec();
  await UserModel.deleteMany({ mobile: { $in: [...TEST_MOBILES] } }).exec();
}

function createTestSmsHarness() {
  const capturedOtps = new Map<string, string[]>();

  const provider: SmsProvider = {
    name: 'integration-test-sms-capture',
    async sendSms(payload) {
      const match = /\b(\d{6})\b/.exec(payload.message);
      if (!match?.[1]) {
        throw new Error('OTP code missing from SMS payload.');
      }
      const list = capturedOtps.get(payload.to) ?? [];
      list.push(match[1]);
      capturedOtps.set(payload.to, list);
      return {
        delivered: true,
        simulated: false,
        provider: 'integration-test-sms-capture',
        messageId: `test-msg-${crypto.randomUUID()}`,
      };
    },
  };

  return {
    provider,
    latestOtpFor(mobile: string): string {
      const list = capturedOtps.get(mobile);
      const latest = list?.at(-1);
      if (!latest) {
        throw new Error(`No captured OTP found for ${mobile}`);
      }
      return latest;
    },
  };
}

describe('MongoDB rs0 authentication integration tests', () => {
  let clock = new Date('2026-12-09T12:00:00.000Z');
  const smsHarness = createTestSmsHarness();
  const smsService = createSmsService(smsHarness.provider);
  const otpService = createOtpService({
    smsService,
    now: () => clock,
  });
  const authService = createAuthService({
    otpService,
    now: () => clock,
  });

  before(async () => {
    await connectDatabase();
    const dbStatus = getDatabaseStatus();
    assert.equal(dbStatus.connected, true);
    assert.equal(mongoose.connection.db?.databaseName, TEST_DB_NAME);

    await Promise.all([
      UserModel.syncIndexes(),
      OtpRecordModel.syncIndexes(),
      RefreshSessionModel.syncIndexes(),
    ]);

    await cleanupTestRecords();
  });

  after(async () => {
    try {
      await cleanupTestRecords();
    } finally {
      await disconnectDatabase();
    }
  });

  it('1 & 2. requests OTP via test SMS provider, verifies, and creates a new CUSTOMER account', async () => {
    const mobile = TEST_MOBILES[0];

    const dispatch = await authService.requestOtp({ mobile });
    assert.equal(dispatch.mobile, mobile);
    assert.equal(dispatch.role, 'CUSTOMER');

    const capturedOtp = smsHarness.latestOtpFor(mobile);
    assert.match(capturedOtp, /^\d{6}$/);

    const storedOtp = await OtpRecordModel.findOne({ mobile }).select('+otpHash').lean().exec();
    assert.ok(storedOtp);
    assert.notEqual(storedOtp.otpHash, capturedOtp);
    assert.equal(storedOtp.purpose, 'CUSTOMER_AUTH');

    const session = await authService.authenticateWithOtp({
      mobile,
      otp: capturedOtp,
      clientMeta: { userAgent: 'IntegrationTestRunner', ipAddress: '127.0.0.1' },
    });

    createdUserIds.push(session.user.id);
    assert.equal(session.user.mobile, mobile);
    assert.equal(session.user.role, 'CUSTOMER');

    const accessClaims = verifyAccessToken(session.tokens.accessToken);
    assert.equal(accessClaims.sub, session.user.id);
    assert.equal(accessClaims.role, 'CUSTOMER');

    const dbUser = await findUserById(session.user.id);
    assert.ok(dbUser);
    assert.equal(dbUser.role, 'CUSTOMER');
    assert.equal(dbUser.isActive, true);
    assert.ok(dbUser.lastLoginAt instanceof Date);

    const dbSession = await RefreshSessionModel.findOne({
      tokenHash: hashRefreshToken(session.tokens.refreshToken),
    })
      .select('+tokenHash')
      .lean()
      .exec();
    assert.ok(dbSession);
    assert.equal(dbSession.revokedAt, null);
  });

  it('3. logs in an existing CUSTOMER without creating a duplicate account', async () => {
    const mobile = TEST_MOBILES[1];

    await authService.requestOtp({ mobile });
    const firstOtp = smsHarness.latestOtpFor(mobile);
    const firstAuth = await authService.authenticateWithOtp({ mobile, otp: firstOtp });
    createdUserIds.push(firstAuth.user.id);

    clock = new Date(clock.getTime() + 65_000);

    await authService.requestOtp({ mobile });
    const secondOtp = smsHarness.latestOtpFor(mobile);
    const secondAuth = await authService.authenticateWithOtp({ mobile, otp: secondOtp });

    assert.equal(secondAuth.user.id, firstAuth.user.id);
    const count = await UserModel.countDocuments({ mobile }).exec();
    assert.equal(count, 1);
  });

  it('4. enforces OTP expiration and atomic invalid attempt limits', async () => {
    const expiredMobile = TEST_MOBILES[2];
    await authService.requestOtp({ mobile: expiredMobile });
    const expiredOtp = smsHarness.latestOtpFor(expiredMobile);

    clock = new Date(clock.getTime() + 305_000);
    await assert.rejects(
      () => authService.authenticateWithOtp({ mobile: expiredMobile, otp: expiredOtp }),
      (err: unknown) => err instanceof AppError && err.statusCode === 401,
    );

    const attemptsMobile = TEST_MOBILES[3];
    const cappedOtpService = createOtpService({
      smsService,
      config: {
        otpExpiresInSeconds: 300,
        otpResendCooldownSeconds: 60,
        otpMaxAttempts: 3,
      },
      now: () => clock,
    });
    const cappedAuthService = createAuthService({
      otpService: cappedOtpService,
      now: () => clock,
    });

    await cappedAuthService.requestOtp({ mobile: attemptsMobile });
    const validOtp = smsHarness.latestOtpFor(attemptsMobile);
    const wrongOtp = validOtp === '000000' ? '111111' : '000000';

    await assert.rejects(
      () => cappedAuthService.authenticateWithOtp({ mobile: attemptsMobile, otp: wrongOtp }),
      (err: unknown) => err instanceof AppError && err.statusCode === 401,
    );
    await assert.rejects(
      () => cappedAuthService.authenticateWithOtp({ mobile: attemptsMobile, otp: wrongOtp }),
      (err: unknown) => err instanceof AppError && err.statusCode === 401,
    );
    await assert.rejects(
      () => cappedAuthService.authenticateWithOtp({ mobile: attemptsMobile, otp: wrongOtp }),
      (err: unknown) => err instanceof AppError && err.statusCode === 429 && err.code === 'TOO_MANY_REQUESTS',
    );

    const lockedRecord = await OtpRecordModel.findOne({ mobile: attemptsMobile }).lean().exec();
    assert.ok(lockedRecord);
    assert.equal(lockedRecord.attempts, 3);
    assert.ok(lockedRecord.invalidatedAt instanceof Date);

    await assert.rejects(
      () => cappedAuthService.authenticateWithOtp({ mobile: attemptsMobile, otp: validOtp }),
      (err: unknown) => err instanceof AppError && err.statusCode === 401,
    );
  });

  it('5. prevents OTP replay after successful verification', async () => {
    const mobile = TEST_MOBILES[4];

    await authService.requestOtp({ mobile });
    const otp = smsHarness.latestOtpFor(mobile);

    const first = await authService.authenticateWithOtp({ mobile, otp });
    createdUserIds.push(first.user.id);

    const consumedDoc = await OtpRecordModel.findOne({ mobile }).lean().exec();
    assert.ok(consumedDoc?.consumedAt instanceof Date);

    await assert.rejects(
      () => authService.authenticateWithOtp({ mobile, otp }),
      (err: unknown) => err instanceof AppError && err.statusCode === 401,
    );

    const sessionCount = await RefreshSessionModel.countDocuments({
      userId: new mongoose.Types.ObjectId(first.user.id),
    }).exec();
    assert.equal(sessionCount, 1);
  });

  it('6. commits multi-write auth transactions and rolls back all writes on mid-transaction failure', async () => {
    const mobile = TEST_MOBILES[5];
    await authService.requestOtp({ mobile });
    const otp = smsHarness.latestOtpFor(mobile);

    const failingTxAuthService = createAuthService({
      otpService,
      runInTransaction: runInMongoTransaction,
      createRefreshSession: async () => {
        throw new Error('Simulated session persistence failure');
      },
      now: () => clock,
    });

    await assert.rejects(
      () => failingTxAuthService.authenticateWithOtp({ mobile, otp }),
      /Simulated session persistence failure/,
    );

    const rolledBackUser = await findUserByMobile(mobile);
    assert.equal(rolledBackUser, null);

    const rolledBackOtp = await OtpRecordModel.findOne({ mobile }).lean().exec();
    assert.ok(rolledBackOtp);
    assert.equal(rolledBackOtp.consumedAt, null);

    // Retry with working authService succeeds and commits atomically
    const committed = await authService.authenticateWithOtp({ mobile, otp });
    createdUserIds.push(committed.user.id);

    const committedUser = await findUserByMobile(mobile);
    assert.ok(committedUser);
    const committedOtp = await OtpRecordModel.findOne({ mobile }).lean().exec();
    assert.ok(committedOtp?.consumedAt instanceof Date);
  });

  it('7 & 8. rotates refresh tokens and revokes entire token family on reuse detection', async () => {
    const mobile = TEST_MOBILES[6];
    await authService.requestOtp({ mobile });
    const otp = smsHarness.latestOtpFor(mobile);

    const session1 = await authService.authenticateWithOtp({ mobile, otp });
    createdUserIds.push(session1.user.id);

    const session2 = await authService.refreshAuthSession({
      refreshToken: session1.tokens.refreshToken,
      clientMeta: { userAgent: 'RotatedClient', ipAddress: '127.0.0.1' },
    });
    assert.notEqual(session2.tokens.refreshToken, session1.tokens.refreshToken);

    const hash1 = hashRefreshToken(session1.tokens.refreshToken);
    const hash2 = hashRefreshToken(session2.tokens.refreshToken);

    const dbSession1 = await RefreshSessionModel.findOne({ tokenHash: hash1 })
      .select('+tokenHash +replacedByTokenHash')
      .lean()
      .exec();
    const dbSession2 = await RefreshSessionModel.findOne({ tokenHash: hash2 })
      .select('+tokenHash')
      .lean()
      .exec();

    assert.ok(dbSession1?.revokedAt instanceof Date);
    assert.equal(dbSession1.replacedByTokenHash, hash2);
    assert.equal(dbSession2?.revokedAt, null);
    assert.equal(dbSession1.tokenFamily, dbSession2?.tokenFamily);

    // Replay of old session1 token triggers reuse detection and revokes the whole family
    await assert.rejects(
      () => authService.refreshAuthSession({ refreshToken: session1.tokens.refreshToken }),
      (err: unknown) => err instanceof AppError && err.statusCode === 401,
    );

    const revokedSession2 = await RefreshSessionModel.findOne({ tokenHash: hash2 }).lean().exec();
    assert.ok(revokedSession2?.revokedAt instanceof Date);

    await assert.rejects(
      () => authService.refreshAuthSession({ refreshToken: session2.tokens.refreshToken }),
      (err: unknown) => err instanceof AppError && err.statusCode === 401,
    );
  });

  it('9. verifies unique and TTL indexes exist and enforce constraints on live MongoDB collections', async () => {
    const userIndexes = await UserModel.collection.indexes();
    const otpIndexes = await OtpRecordModel.collection.indexes();
    const sessionIndexes = await RefreshSessionModel.collection.indexes();

    assert.ok(userIndexes.some((idx) => idx.key.mobile === 1 && idx.unique === true));
    assert.ok(
      otpIndexes.some((idx) => idx.key.expiresAt === 1 && idx.expireAfterSeconds === 0),
    );
    assert.ok(
      sessionIndexes.some((idx) => idx.key.tokenHash === 1 && idx.unique === true),
    );
    assert.ok(
      sessionIndexes.some((idx) => idx.key.expiresAt === 1 && idx.expireAfterSeconds === 0),
    );

    const duplicateMobile = TEST_MOBILES[0];
    await assert.rejects(
      () => createCustomerAccount({ mobile: duplicateMobile }),
      (err: unknown) => err instanceof AppError && err.statusCode === 409 && err.code === 'CONFLICT',
    );

    const existingUser = await findUserByMobile(duplicateMobile);
    assert.ok(existingUser);
    const duplicateTokenHash = crypto.createHash('sha256').update('dup-token').digest('hex');

    await createRefreshSession({
      id: allocateSessionId(),
      userId: existingUser.id,
      tokenHash: duplicateTokenHash,
      tokenFamily: 'dup-family',
      expiresAt: new Date(clock.getTime() + 60_000),
    });

    await assert.rejects(
      () =>
        createRefreshSession({
          id: allocateSessionId(),
          userId: existingUser.id,
          tokenHash: duplicateTokenHash,
          tokenFamily: 'dup-family',
          expiresAt: new Date(clock.getTime() + 60_000),
        }),
      (err: unknown) => err instanceof AppError && err.statusCode === 409 && err.code === 'CONFLICT',
    );
  });
});
