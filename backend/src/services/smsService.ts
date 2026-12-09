import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { env, type EnvConfig } from '../config/env.js';
import type { OtpPurpose } from '../models/OtpRecord.js';
import { API_ERROR_CODES } from '../types/api.js';
import { AppError } from '../utils/AppError.js';

export interface SmsMessagePayload {
  to: string;
  purpose: OtpPurpose;
  message: string;
  expiresInSeconds: number;
}

export interface OtpSmsPayload {
  to: string;
  purpose: OtpPurpose;
  otp: string;
  expiresInSeconds: number;
}

export interface SmsDeliveryReceipt {
  delivered: boolean;
  simulated: boolean;
  provider: string;
  messageId?: string;
}

export interface SmsProvider {
  readonly name: string;
  sendSms(payload: SmsMessagePayload): Promise<SmsDeliveryReceipt>;
}

/**
 * Safe development/test adapter that never logs plaintext OTPs
 * and explicitly marks delivery as simulated rather than delivered.
 */
export class DevelopmentSmsAdapter implements SmsProvider {
  public readonly name = 'dev-noop-adapter';

  public async sendSms(_payload: SmsMessagePayload): Promise<SmsDeliveryReceipt> {
    if (env.nodeEnv === 'production') {
      throw new AppError(
        'SMS delivery provider is not configured.',
        503,
        API_ERROR_CODES.SERVICE_UNAVAILABLE,
      );
    }

    return {
      delivered: false,
      simulated: true,
      provider: this.name,
    };
  }
}

/**
 * Production guard adapter ensuring unconfigured environments never pretend SMS delivery succeeded.
 */
export class UnconfiguredSmsProvider implements SmsProvider {
  public readonly name = 'unconfigured-sms-provider';

  public async sendSms(_payload: SmsMessagePayload): Promise<SmsDeliveryReceipt> {
    throw new AppError(
      'SMS delivery provider is not configured.',
      503,
      API_ERROR_CODES.SERVICE_UNAVAILABLE,
    );
  }
}

export interface SmsService {
  sendOtpSms(payload: OtpSmsPayload): Promise<SmsDeliveryReceipt>;
}

export interface DevOtpOutboxEntry {
  mobile: string;
  purpose: OtpPurpose;
  otp: string;
  expiresAt: string;
}

export interface DevOtpOutboxAdapterOptions {
  outboxFilePath?: string;
  getRuntimeConfig?: () => Pick<EnvConfig, 'nodeEnv' | 'devOtpOutbox'>;
  now?: () => Date;
}

const DEFAULT_DEV_OTP_OUTBOX_PATH = fileURLToPath(
  new URL('../../logs/dev-otp-outbox.json', import.meta.url),
);

function extractOtpFromMessage(message: string): string | null {
  const match = /\bcode is (\d{4,10})\b/.exec(message);
  return match ? match[1] : null;
}

/**
 * Opt-in local development adapter that writes the latest OTP payload
 * atomically to backend/logs/dev-otp-outbox.json only when
 * NODE_ENV=development and DEV_OTP_OUTBOX=true.
 */
export class DevOtpOutboxSmsAdapter implements SmsProvider {
  public readonly name = 'dev-otp-outbox-adapter';
  private readonly outboxFilePath: string;
  private readonly getRuntimeConfig: () => Pick<EnvConfig, 'nodeEnv' | 'devOtpOutbox'>;
  private readonly now: () => Date;

  public constructor(options: DevOtpOutboxAdapterOptions = {}) {
    this.outboxFilePath = options.outboxFilePath ?? DEFAULT_DEV_OTP_OUTBOX_PATH;
    this.getRuntimeConfig = options.getRuntimeConfig ?? (() => env);
    this.now = options.now ?? (() => new Date());
  }

  public async sendSms(payload: SmsMessagePayload): Promise<SmsDeliveryReceipt> {
    const runtimeConfig = this.getRuntimeConfig();
    if (runtimeConfig.nodeEnv !== 'development' || !runtimeConfig.devOtpOutbox) {
      throw new AppError(
        'Development OTP outbox is disabled.',
        503,
        API_ERROR_CODES.SERVICE_UNAVAILABLE,
      );
    }

    const otp = extractOtpFromMessage(payload.message);
    if (!otp) {
      throw new AppError(
        'Unable to format development OTP outbox entry.',
        503,
        API_ERROR_CODES.SERVICE_UNAVAILABLE,
      );
    }

    const entry: DevOtpOutboxEntry = {
      mobile: payload.to,
      purpose: payload.purpose,
      otp,
      expiresAt: new Date(this.now().getTime() + payload.expiresInSeconds * 1000).toISOString(),
    };

    const directory = path.dirname(this.outboxFilePath);
    const tempFilePath = path.join(
      directory,
      `${path.basename(this.outboxFilePath)}.${process.pid}.${crypto.randomUUID()}.tmp`,
    );

    try {
      await fs.mkdir(directory, { recursive: true });
      await fs.writeFile(tempFilePath, `${JSON.stringify(entry, null, 2)}\n`, 'utf8');
      await fs.rename(tempFilePath, this.outboxFilePath);
    } catch {
      await fs.rm(tempFilePath, { force: true }).catch(() => undefined);
      throw new AppError(
        'Failed to write development OTP outbox entry.',
        503,
        API_ERROR_CODES.SERVICE_UNAVAILABLE,
      );
    }

    return {
      delivered: false,
      simulated: true,
      provider: this.name,
    };
  }
}

function buildOtpSmsMessage(otp: string, expiresInSeconds: number): string {
  const minutes = Math.max(1, Math.ceil(expiresInSeconds / 60));
  return `Your LocalShop verification code is ${otp}. It expires in ${minutes} minute(s). Do not share this code.`;
}

export function selectDefaultSmsProvider(
  runtimeConfig: Pick<EnvConfig, 'nodeEnv' | 'devOtpOutbox'> = env,
): SmsProvider {
  if (runtimeConfig.nodeEnv === 'production') {
    return new UnconfiguredSmsProvider();
  }

  if (runtimeConfig.nodeEnv === 'development' && runtimeConfig.devOtpOutbox) {
    return new DevOtpOutboxSmsAdapter({
      getRuntimeConfig: () => runtimeConfig,
    });
  }

  return new DevelopmentSmsAdapter();
}

/**
 * Creates a provider-independent SMS delivery service.
 */
export function createSmsService(provider: SmsProvider = selectDefaultSmsProvider()): SmsService {
  return {
    async sendOtpSms({ to, purpose, otp, expiresInSeconds }: OtpSmsPayload): Promise<SmsDeliveryReceipt> {
      try {
        const receipt = await provider.sendSms({
          to,
          purpose,
          message: buildOtpSmsMessage(otp, expiresInSeconds),
          expiresInSeconds,
        });

        if (!receipt.delivered && !receipt.simulated) {
          throw new AppError(
            'SMS provider declined message delivery.',
            503,
            API_ERROR_CODES.SERVICE_UNAVAILABLE,
          );
        }

        return receipt;
      } catch (error) {
        if (error instanceof AppError) {
          throw error;
        }
        throw new AppError(
          'Unable to dispatch verification code at this time.',
          503,
          API_ERROR_CODES.SERVICE_UNAVAILABLE,
        );
      }
    },
  };
}

export const smsService: SmsService = createSmsService();
