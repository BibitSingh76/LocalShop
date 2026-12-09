import { Types, type ClientSession, type ModifyResult } from 'mongoose';
import { UserModel, type UserAccountStatus, type UserDocument } from '../models/User.js';
import { API_ERROR_CODES } from '../types/api.js';
import type { UserRole } from '../types/auth.js';
import { AppError } from '../utils/AppError.js';
import { normalizeMobileNumber } from '../utils/mobile.js';

export interface UserRecord {
  id: string;
  mobile: string;
  role: UserRole;
  status: UserAccountStatus;
  isActive: boolean;
  name?: string;
  lastLoginAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateCustomerInput {
  mobile: string;
  name?: string;
}

export interface CreateManagedUserInput {
  mobile: string;
  role: Extract<UserRole, 'SHOPKEEPER' | 'RIDER'>;
  name?: string;
}

export interface UpdateAccountStatusInput {
  status: UserAccountStatus;
  isActive: boolean;
}

function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 11000
  );
}

function parseObjectId(id: string): Types.ObjectId {
  if (!Types.ObjectId.isValid(id)) {
    throw new AppError('Invalid user identifier.', 400, API_ERROR_CODES.BAD_REQUEST);
  }
  return new Types.ObjectId(id);
}

function toUserRecord(doc: UserDocument): UserRecord {
  return {
    id: doc._id.toHexString(),
    mobile: doc.mobile,
    role: doc.role,
    status: doc.status,
    isActive: doc.isActive,
    ...(doc.name ? { name: doc.name } : {}),
    ...(doc.lastLoginAt ? { lastLoginAt: doc.lastLoginAt } : {}),
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

/**
 * Finds a user by ObjectId string.
 */
export async function findUserById(
  userId: string,
  session?: ClientSession,
): Promise<UserRecord | null> {
  const objectId = parseObjectId(userId);
  const doc = await UserModel.findById(objectId)
    .session(session ?? null)
    .lean<UserDocument>()
    .exec();
  return doc ? toUserRecord(doc) : null;
}

/**
 * Finds a user by normalized mobile number.
 */
export async function findUserByMobile(
  rawMobile: string,
  session?: ClientSession,
): Promise<UserRecord | null> {
  const mobile = normalizeMobileNumber(rawMobile);
  const doc = await UserModel.findOne({ mobile })
    .session(session ?? null)
    .lean<UserDocument>()
    .exec();
  return doc ? toUserRecord(doc) : null;
}

/**
 * Creates a new CUSTOMER account. Rejects duplicate mobile numbers with 409 Conflict.
 */
export async function createCustomerAccount({
  mobile: rawMobile,
  name,
}: CreateCustomerInput): Promise<UserRecord> {
  const mobile = normalizeMobileNumber(rawMobile);

  try {
    const created = await UserModel.create({
      mobile,
      role: 'CUSTOMER',
      status: 'ACTIVE',
      isActive: true,
      ...(name?.trim() ? { name: name.trim() } : {}),
    });

    return toUserRecord(created.toObject());
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      throw new AppError(
        'An account with this mobile number already exists.',
        409,
        API_ERROR_CODES.CONFLICT,
      );
    }
    throw error;
  }
}

/**
 * Atomically finds an existing account by mobile or creates a new CUSTOMER account on insert.
 * Existing accounts retain their stored role so staff roles cannot be overwritten.
 */
export async function findOrCreateCustomerAccount(
  { mobile: rawMobile, name }: CreateCustomerInput,
  session?: ClientSession,
): Promise<{ user: UserRecord; created: boolean }> {
  const mobile = normalizeMobileNumber(rawMobile);

  try {
    const result = await UserModel.findOneAndUpdate(
      { mobile },
      {
        $setOnInsert: {
          mobile,
          role: 'CUSTOMER',
          status: 'ACTIVE',
          isActive: true,
          ...(name?.trim() ? { name: name.trim() } : {}),
        },
      },
      {
        upsert: true,
        returnDocument: 'after',
        includeResultMetadata: true,
        ...(session ? { session } : {}),
      },
    )
      .lean<ModifyResult<UserDocument>>()
      .exec();

    if (!result.value) {
      throw new AppError('Failed to resolve customer account.', 500, API_ERROR_CODES.INTERNAL_SERVER_ERROR);
    }

    const updatedExisting = Boolean(result.lastErrorObject?.updatedExisting);
    return {
      user: toUserRecord(result.value),
      created: !updatedExisting,
    };
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      const existing = await findUserByMobile(mobile, session);
      if (existing) {
        return { user: existing, created: false };
      }
      throw new AppError(
        'An account with this mobile number already exists.',
        409,
        API_ERROR_CODES.CONFLICT,
      );
    }
    throw error;
  }
}

/**
 * Provisions a SHOPKEEPER or RIDER account for authorized internal workflows only.
 */
export async function createManagedAccount({
  mobile: rawMobile,
  role,
  name,
}: CreateManagedUserInput): Promise<UserRecord> {
  const mobile = normalizeMobileNumber(rawMobile);

  try {
    const created = await UserModel.create({
      mobile,
      role,
      status: 'ACTIVE',
      isActive: true,
      ...(name?.trim() ? { name: name.trim() } : {}),
    });

    return toUserRecord(created.toObject());
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      throw new AppError(
        'An account with this mobile number already exists.',
        409,
        API_ERROR_CODES.CONFLICT,
      );
    }
    throw error;
  }
}

/**
 * Updates the user's last login timestamp.
 */
export async function updateUserLastLoginAt(
  userId: string,
  timestamp: Date = new Date(),
  session?: ClientSession,
): Promise<UserRecord | null> {
  const objectId = parseObjectId(userId);
  const updated = await UserModel.findByIdAndUpdate(
    objectId,
    { $set: { lastLoginAt: timestamp } },
    { returnDocument: 'after', ...(session ? { session } : {}) },
  )
    .lean<UserDocument>()
    .exec();

  return updated ? toUserRecord(updated) : null;
}

/**
 * Updates account status and active flag for a user.
 */
export async function updateUserAccountStatus(
  userId: string,
  { status, isActive }: UpdateAccountStatusInput,
): Promise<UserRecord | null> {
  const objectId = parseObjectId(userId);
  const updated = await UserModel.findByIdAndUpdate(
    objectId,
    { $set: { status, isActive } },
    { returnDocument: 'after' },
  )
    .lean<UserDocument>()
    .exec();

  return updated ? toUserRecord(updated) : null;
}
