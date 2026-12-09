import mongoose, { Schema, type Model, type Types } from 'mongoose';

export interface RefreshSessionDocument {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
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

const refreshSessionSchema = new Schema<RefreshSessionDocument>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    tokenHash: {
      type: String,
      required: true,
      unique: true,
      select: false,
    },
    tokenFamily: {
      type: String,
      required: true,
      trim: true,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
    revokedAt: {
      type: Date,
      default: null,
    },
    replacedByTokenHash: {
      type: String,
      default: null,
      select: false,
    },
    userAgent: {
      type: String,
      trim: true,
      maxlength: 256,
    },
    ipAddress: {
      type: String,
      trim: true,
      maxlength: 64,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

// Automatically remove expired refresh session records via MongoDB TTL monitor.
refreshSessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
refreshSessionSchema.index({ tokenFamily: 1, revokedAt: 1 });
refreshSessionSchema.index({ userId: 1, revokedAt: 1 });

export const RefreshSessionModel: Model<RefreshSessionDocument> =
  (mongoose.models.RefreshSession as Model<RefreshSessionDocument> | undefined) ??
  mongoose.model<RefreshSessionDocument>('RefreshSession', refreshSessionSchema);
