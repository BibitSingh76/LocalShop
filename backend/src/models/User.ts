import mongoose, { Schema, type Model, type Types } from 'mongoose';
import { USER_ROLES, type UserRole } from '../types/auth.js';

export const USER_ACCOUNT_STATUSES = ['ACTIVE', 'INACTIVE', 'SUSPENDED'] as const;
export type UserAccountStatus = (typeof USER_ACCOUNT_STATUSES)[number];

export interface UserDocument {
  _id: Types.ObjectId;
  mobile: string;
  role: UserRole;
  status: UserAccountStatus;
  isActive: boolean;
  name?: string;
  lastLoginAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const userSchema = new Schema<UserDocument>(
  {
    mobile: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      match: /^\+?[1-9]\d{6,14}$/,
    },
    role: {
      type: String,
      enum: USER_ROLES,
      required: true,
      default: 'CUSTOMER',
    },
    status: {
      type: String,
      enum: USER_ACCOUNT_STATUSES,
      required: true,
      default: 'ACTIVE',
    },
    isActive: {
      type: Boolean,
      required: true,
      default: true,
    },
    name: {
      type: String,
      trim: true,
      maxlength: 100,
    },
    lastLoginAt: {
      type: Date,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

userSchema.index({ role: 1, isActive: 1 });

export const UserModel: Model<UserDocument> =
  (mongoose.models.User as Model<UserDocument> | undefined) ??
  mongoose.model<UserDocument>('User', userSchema);
