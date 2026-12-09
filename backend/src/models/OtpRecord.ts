import mongoose, { Schema, type Model, type Types } from 'mongoose';

export const OTP_PURPOSES = ['CUSTOMER_AUTH', 'SHOPKEEPER_AUTH', 'RIDER_AUTH'] as const;
export type OtpPurpose = (typeof OTP_PURPOSES)[number];

export interface OtpRecordDocument {
  _id: Types.ObjectId;
  mobile: string;
  otpHash: string;
  purpose: OtpPurpose;
  expiresAt: Date;
  attempts: number;
  maxAttempts: number;
  resendAvailableAt: Date;
  consumedAt: Date | null;
  invalidatedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const otpRecordSchema = new Schema<OtpRecordDocument>(
  {
    mobile: {
      type: String,
      required: true,
      trim: true,
      match: /^\+?[1-9]\d{6,14}$/,
    },
    otpHash: {
      type: String,
      required: true,
      select: false,
    },
    purpose: {
      type: String,
      enum: OTP_PURPOSES,
      required: true,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
    attempts: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
    },
    maxAttempts: {
      type: Number,
      required: true,
      min: 1,
    },
    resendAvailableAt: {
      type: Date,
      required: true,
    },
    consumedAt: {
      type: Date,
      default: null,
    },
    invalidatedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

// Automatically remove expired OTP records via MongoDB TTL monitor.
otpRecordSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
otpRecordSchema.index({ mobile: 1, purpose: 1, createdAt: -1 });

export const OtpRecordModel: Model<OtpRecordDocument> =
  (mongoose.models.OtpRecord as Model<OtpRecordDocument> | undefined) ??
  mongoose.model<OtpRecordDocument>('OtpRecord', otpRecordSchema);
