import type { ClientSession } from 'mongoose';
import {
  OtpRecordModel,
  type OtpPurpose,
  type OtpRecordDocument,
} from '../models/OtpRecord.js';
import { normalizeMobileNumber } from '../utils/mobile.js';

export interface OtpChallengeMeta {
  id: string;
  mobile: string;
  purpose: OtpPurpose;
  expiresAt: Date;
  attempts: number;
  maxAttempts: number;
  resendAvailableAt: Date;
}

export interface CreateOtpChallengeInput {
  mobile: string;
  purpose: OtpPurpose;
  otpHash: string;
  expiresAt: Date;
  resendAvailableAt: Date;
  maxAttempts: number;
}

export interface VerifyAndConsumeOtpInput {
  mobile: string;
  purpose: OtpPurpose;
  verifyHash: (expectedHash: string) => boolean;
  now?: Date;
  session?: ClientSession;
}

export type OtpVerificationResult =
  | { status: 'VERIFIED'; challengeId: string; mobile: string; purpose: OtpPurpose }
  | { status: 'NOT_FOUND_OR_EXPIRED' }
  | { status: 'MAX_ATTEMPTS_EXCEEDED' }
  | { status: 'INVALID_OTP'; attemptsRemaining: number }
  | { status: 'ALREADY_CONSUMED' };

function toOtpChallengeMeta(doc: Omit<OtpRecordDocument, 'otpHash'>): OtpChallengeMeta {
  return {
    id: doc._id.toHexString(),
    mobile: doc.mobile,
    purpose: doc.purpose,
    expiresAt: doc.expiresAt,
    attempts: doc.attempts,
    maxAttempts: doc.maxAttempts,
    resendAvailableAt: doc.resendAvailableAt,
  };
}

/**
 * Returns metadata (without otpHash) for the latest active OTP challenge.
 */
export async function findLatestActiveOtpMeta(
  rawMobile: string,
  purpose: OtpPurpose,
  now: Date = new Date(),
): Promise<OtpChallengeMeta | null> {
  const mobile = normalizeMobileNumber(rawMobile);
  const doc = await OtpRecordModel.findOne({
    mobile,
    purpose,
    consumedAt: null,
    invalidatedAt: null,
    expiresAt: { $gt: now },
  })
    .sort({ createdAt: -1 })
    .lean<Omit<OtpRecordDocument, 'otpHash'>>()
    .exec();

  return doc ? toOtpChallengeMeta(doc) : null;
}

/**
 * Invalidates all active OTP challenges for a mobile number and purpose.
 */
export async function invalidateActiveOtpChallenges(
  rawMobile: string,
  purpose: OtpPurpose,
  now: Date = new Date(),
): Promise<number> {
  const mobile = normalizeMobileNumber(rawMobile);
  const result = await OtpRecordModel.updateMany(
    {
      mobile,
      purpose,
      consumedAt: null,
      invalidatedAt: null,
    },
    { $set: { invalidatedAt: now } },
  ).exec();

  return result.modifiedCount;
}

/**
 * Invalidates prior active OTPs for the same mobile/purpose and stores a new hashed OTP challenge.
 */
export async function createOtpChallenge(
  input: CreateOtpChallengeInput,
  now: Date = new Date(),
): Promise<OtpChallengeMeta> {
  const mobile = normalizeMobileNumber(input.mobile);
  await invalidateActiveOtpChallenges(mobile, input.purpose, now);

  const created = await OtpRecordModel.create({
    mobile,
    purpose: input.purpose,
    otpHash: input.otpHash,
    expiresAt: input.expiresAt,
    resendAvailableAt: input.resendAvailableAt,
    maxAttempts: input.maxAttempts,
    attempts: 0,
    consumedAt: null,
    invalidatedAt: null,
  });

  return toOtpChallengeMeta(created.toObject());
}

/**
 * Atomically verifies an OTP hash against the active challenge, increments failed attempts,
 * invalidates on max attempts, and consumes the OTP atomically on match.
 */
export async function verifyAndConsumeOtpChallenge({
  mobile: rawMobile,
  purpose,
  verifyHash,
  now = new Date(),
  session,
}: VerifyAndConsumeOtpInput): Promise<OtpVerificationResult> {
  const mobile = normalizeMobileNumber(rawMobile);

  const challenge = await OtpRecordModel.findOne({
    mobile,
    purpose,
    consumedAt: null,
    invalidatedAt: null,
    expiresAt: { $gt: now },
  })
    .session(session ?? null)
    .sort({ createdAt: -1 })
    .select('+otpHash')
    .lean<OtpRecordDocument>()
    .exec();

  if (!challenge) {
    return { status: 'NOT_FOUND_OR_EXPIRED' };
  }

  if (challenge.attempts >= challenge.maxAttempts) {
    await OtpRecordModel.updateOne(
      { _id: challenge._id, invalidatedAt: null },
      { $set: { invalidatedAt: now } },
      session ? { session } : undefined,
    ).exec();
    return { status: 'MAX_ATTEMPTS_EXCEEDED' };
  }

  const isMatch = verifyHash(challenge.otpHash);

  if (!isMatch) {
    const updated = await OtpRecordModel.findOneAndUpdate(
      {
        _id: challenge._id,
        consumedAt: null,
        invalidatedAt: null,
      },
      [
        {
          $set: {
            attempts: { $add: ['$attempts', 1] },
            invalidatedAt: {
              $cond: [
                { $gte: [{ $add: ['$attempts', 1] }, '$maxAttempts'] },
                now,
                '$invalidatedAt',
              ],
            },
          },
        },
      ],
      {
        returnDocument: 'after',
        updatePipeline: true,
        ...(session ? { session } : {}),
      },
    )
      .lean<Omit<OtpRecordDocument, 'otpHash'>>()
      .exec();

    if (!updated) {
      return { status: 'NOT_FOUND_OR_EXPIRED' };
    }

    if (updated.attempts >= updated.maxAttempts) {
      return { status: 'MAX_ATTEMPTS_EXCEEDED' };
    }

    return {
      status: 'INVALID_OTP',
      attemptsRemaining: Math.max(0, updated.maxAttempts - updated.attempts),
    };
  }

  const consumed = await OtpRecordModel.findOneAndUpdate(
    {
      _id: challenge._id,
      consumedAt: null,
      invalidatedAt: null,
      expiresAt: { $gt: now },
      $expr: { $lt: ['$attempts', '$maxAttempts'] },
    },
    { $set: { consumedAt: now } },
    { returnDocument: 'after', ...(session ? { session } : {}) },
  )
    .lean<Omit<OtpRecordDocument, 'otpHash'>>()
    .exec();

  if (!consumed) {
    return { status: 'ALREADY_CONSUMED' };
  }

  return {
    status: 'VERIFIED',
    challengeId: consumed._id.toHexString(),
    mobile: consumed.mobile,
    purpose: consumed.purpose,
  };
}
