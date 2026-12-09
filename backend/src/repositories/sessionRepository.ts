import { Types, type ClientSession } from 'mongoose';
import {
  RefreshSessionModel,
  type RefreshSessionDocument,
} from '../models/RefreshSession.js';
import { API_ERROR_CODES } from '../types/api.js';
import { AppError } from '../utils/AppError.js';

export interface SessionSummary {
  id: string;
  userId: string;
  tokenFamily: string;
  expiresAt: Date;
  revokedAt: Date | null;
  userAgent?: string;
  ipAddress?: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateSessionInput {
  id?: string;
  userId: string;
  tokenHash: string;
  tokenFamily: string;
  expiresAt: Date;
  userAgent?: string;
  ipAddress?: string;
}

export interface RotateSessionInput {
  currentTokenHash: string;
  newSessionId: string;
  newTokenHash: string;
  newExpiresAt: Date;
  userAgent?: string;
  ipAddress?: string;
  now?: Date;
  session?: ClientSession;
}

export type SessionRotationResult =
  | { status: 'ROTATED'; session: SessionSummary }
  | { status: 'NOT_FOUND' }
  | { status: 'EXPIRED' }
  | { status: 'REUSE_DETECTED'; userId: string; tokenFamily: string };

function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 11000
  );
}

function parseObjectId(id: string, label: string): Types.ObjectId {
  if (!Types.ObjectId.isValid(id)) {
    throw new AppError(`Invalid ${label} identifier.`, 400, API_ERROR_CODES.BAD_REQUEST);
  }
  return new Types.ObjectId(id);
}

function sanitizeClientField(value: string | undefined, maxLength: number): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed) {
    return undefined;
  }
  return trimmed.slice(0, maxLength);
}

function toSessionSummary(
  doc: Omit<RefreshSessionDocument, 'tokenHash' | 'replacedByTokenHash'>,
): SessionSummary {
  return {
    id: doc._id.toHexString(),
    userId: doc.userId.toHexString(),
    tokenFamily: doc.tokenFamily,
    expiresAt: doc.expiresAt,
    revokedAt: doc.revokedAt,
    ...(doc.userAgent ? { userAgent: doc.userAgent } : {}),
    ...(doc.ipAddress ? { ipAddress: doc.ipAddress } : {}),
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

/**
 * Generates a new ObjectId hex string for pre-signing refresh JWTs with sessionId.
 */
export function allocateSessionId(): string {
  return new Types.ObjectId().toHexString();
}

/**
 * Persists a new hashed refresh session without returning token hashes.
 */
export async function createRefreshSession(
  input: CreateSessionInput,
  session?: ClientSession,
): Promise<SessionSummary> {
  const userObjectId = parseObjectId(input.userId, 'user');
  const sessionObjectId = input.id ? parseObjectId(input.id, 'session') : new Types.ObjectId();

  try {
    const [created] = await RefreshSessionModel.create(
      [
        {
          _id: sessionObjectId,
          userId: userObjectId,
          tokenHash: input.tokenHash,
          tokenFamily: input.tokenFamily,
          expiresAt: input.expiresAt,
          revokedAt: null,
          replacedByTokenHash: null,
          userAgent: sanitizeClientField(input.userAgent, 256),
          ipAddress: sanitizeClientField(input.ipAddress, 64),
        },
      ],
      session ? { session } : undefined,
    );

    if (!created) {
      throw new AppError('Failed to create refresh session.', 500, API_ERROR_CODES.INTERNAL_SERVER_ERROR);
    }

    return toSessionSummary(created.toObject());
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      throw new AppError('Session conflict detected.', 409, API_ERROR_CODES.CONFLICT);
    }
    throw error;
  }
}

/**
 * Revokes all unrevoked sessions belonging to a token family.
 */
export async function revokeTokenFamily(
  tokenFamily: string,
  now: Date = new Date(),
  session?: ClientSession,
): Promise<number> {
  const result = await RefreshSessionModel.updateMany(
    { tokenFamily, revokedAt: null },
    { $set: { revokedAt: now } },
    session ? { session } : undefined,
  ).exec();

  return result.modifiedCount;
}

/**
 * Atomically rotates an active refresh session and revokes the entire token family if reuse is detected.
 */
export async function rotateRefreshSession({
  currentTokenHash,
  newSessionId,
  newTokenHash,
  newExpiresAt,
  userAgent,
  ipAddress,
  now = new Date(),
  session,
}: RotateSessionInput): Promise<SessionRotationResult> {
  const existing = await RefreshSessionModel.findOne({ tokenHash: currentTokenHash })
    .session(session ?? null)
    .lean<Omit<RefreshSessionDocument, 'tokenHash' | 'replacedByTokenHash'>>()
    .exec();

  if (!existing) {
    return { status: 'NOT_FOUND' };
  }

  if (existing.revokedAt !== null) {
    await revokeTokenFamily(existing.tokenFamily, now, session);
    return {
      status: 'REUSE_DETECTED',
      userId: existing.userId.toHexString(),
      tokenFamily: existing.tokenFamily,
    };
  }

  if (existing.expiresAt <= now) {
    return { status: 'EXPIRED' };
  }

  const rotated = await RefreshSessionModel.findOneAndUpdate(
    {
      _id: existing._id,
      revokedAt: null,
      expiresAt: { $gt: now },
    },
    {
      $set: {
        revokedAt: now,
        replacedByTokenHash: newTokenHash,
      },
    },
    { returnDocument: 'after', ...(session ? { session } : {}) },
  )
    .lean<Omit<RefreshSessionDocument, 'tokenHash' | 'replacedByTokenHash'>>()
    .exec();

  if (!rotated) {
    await revokeTokenFamily(existing.tokenFamily, now, session);
    return {
      status: 'REUSE_DETECTED',
      userId: existing.userId.toHexString(),
      tokenFamily: existing.tokenFamily,
    };
  }

  const nextSession = await createRefreshSession(
    {
      id: newSessionId,
      userId: existing.userId.toHexString(),
      tokenHash: newTokenHash,
      tokenFamily: existing.tokenFamily,
      expiresAt: newExpiresAt,
      userAgent,
      ipAddress,
    },
    session,
  );

  return {
    status: 'ROTATED',
    session: nextSession,
  };
}

/**
 * Revokes a single active refresh session matching the hashed token.
 */
export async function revokeSessionByTokenHash(
  tokenHash: string,
  now: Date = new Date(),
): Promise<boolean> {
  const result = await RefreshSessionModel.updateOne(
    { tokenHash, revokedAt: null },
    { $set: { revokedAt: now } },
  ).exec();

  return result.modifiedCount > 0;
}

/**
 * Revokes a specific active session owned by the given user.
 */
export async function revokeSessionByIdForUser(
  sessionId: string,
  userId: string,
  now: Date = new Date(),
): Promise<boolean> {
  const sessionObjectId = parseObjectId(sessionId, 'session');
  const userObjectId = parseObjectId(userId, 'user');

  const result = await RefreshSessionModel.updateOne(
    { _id: sessionObjectId, userId: userObjectId, revokedAt: null },
    { $set: { revokedAt: now } },
  ).exec();

  return result.modifiedCount > 0;
}

/**
 * Revokes all active refresh sessions for a user (secure logout-all).
 */
export async function revokeAllUserSessions(
  userId: string,
  now: Date = new Date(),
): Promise<number> {
  const userObjectId = parseObjectId(userId, 'user');
  const result = await RefreshSessionModel.updateMany(
    { userId: userObjectId, revokedAt: null },
    { $set: { revokedAt: now } },
  ).exec();

  return result.modifiedCount;
}

/**
 * Lists active, non-expired sessions for a user without exposing token hashes.
 */
export async function findActiveSessionsByUserId(
  userId: string,
  now: Date = new Date(),
): Promise<SessionSummary[]> {
  const userObjectId = parseObjectId(userId, 'user');
  const docs = await RefreshSessionModel.find({
    userId: userObjectId,
    revokedAt: null,
    expiresAt: { $gt: now },
  })
    .sort({ createdAt: -1 })
    .lean<Array<Omit<RefreshSessionDocument, 'tokenHash' | 'replacedByTokenHash'>>>()
    .exec();

  return docs.map(toSessionSummary);
}
