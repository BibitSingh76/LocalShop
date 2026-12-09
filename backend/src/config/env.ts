import dotenv from 'dotenv';

dotenv.config();

export type NodeEnv = 'development' | 'test' | 'production';
export type CookieSameSite = 'lax' | 'strict' | 'none';
export type JwtDurationString = `${number}${'s' | 'm' | 'h' | 'd'}`;

export interface EnvConfig {
  nodeEnv: NodeEnv;
  port: number;
  mongodbUri?: string;
  frontendUrl: string;
  apiPrefix: string;
  jwtAccessSecret: string;
  jwtRefreshSecret: string;
  jwtAccessExpiresIn: JwtDurationString;
  jwtRefreshExpiresIn: JwtDurationString;
  otpHmacSecret: string;
  otpExpiresInSeconds: number;
  otpResendCooldownSeconds: number;
  otpMaxAttempts: number;
  cookieSecure: boolean;
  cookieSameSite: CookieSameSite;
  cookieDomain?: string;
  csrfCookieName: string;
  csrfHeaderName: string;
  devOtpOutbox: boolean;
}

const VALID_NODE_ENVS: readonly NodeEnv[] = ['development', 'test', 'production'];
const VALID_SAME_SITE_VALUES: readonly CookieSameSite[] = ['lax', 'strict', 'none'];
const DEV_ACCESS_SECRET_FALLBACK = 'localshop-dev-access-secret-not-for-production';
const DEV_REFRESH_SECRET_FALLBACK = 'localshop-dev-refresh-secret-not-for-production';
const DEV_OTP_HMAC_SECRET_FALLBACK = 'localshop-dev-otp-hmac-secret-not-for-production';
const MIN_PRODUCTION_SECRET_LENGTH = 32;
const MIN_PRODUCTION_SECRET_UNIQUE_CHARS = 10;
const INSECURE_SECRET_MARKERS = [
  'localshop-dev-',
  'not-for-production',
  'placeholder',
  'changeme',
  'change-me',
  'change_this',
  'replace-with',
  'replace_with',
  'your-secret',
  'your_secret',
];

function parseNodeEnv(raw: string | undefined): NodeEnv {
  const value = raw?.trim() || 'development';
  if ((VALID_NODE_ENVS as readonly string[]).includes(value)) {
    return value as NodeEnv;
  }
  throw new Error(`Invalid NODE_ENV "${value}". Expected one of: ${VALID_NODE_ENVS.join(', ')}.`);
}

function parsePort(raw: string | undefined): number {
  const value = raw?.trim() || '5000';
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid PORT "${value}". Expected an integer between 1 and 65535.`);
  }
  return port;
}

function parseFrontendUrl(raw: string | undefined, nodeEnv: NodeEnv): string {
  const trimmed = raw?.trim();
  if (!trimmed) {
    if (nodeEnv === 'production') {
      throw new Error('FRONTEND_URL environment variable is required in production.');
    }
    return 'http://localhost:5173';
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Invalid FRONTEND_URL "${trimmed}". Expected a valid HTTP/HTTPS URL.`);
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Invalid FRONTEND_URL protocol "${parsed.protocol}". Expected http or https.`);
  }

  return trimmed.replace(/\/+$/, '');
}

function parseMongoUri(raw: string | undefined, nodeEnv: NodeEnv): string | undefined {
  const trimmed = raw?.trim();
  if (!trimmed) {
    if (nodeEnv === 'production') {
      throw new Error('MONGODB_URI environment variable is required in production.');
    }
    return undefined;
  }

  if (!trimmed.startsWith('mongodb://') && !trimmed.startsWith('mongodb+srv://')) {
    throw new Error('Invalid MONGODB_URI. Expected URI starting with mongodb:// or mongodb+srv://.');
  }

  return trimmed;
}

function parseApiPrefix(raw: string | undefined): string {
  const trimmed = raw?.trim() || '/api/v1';
  const withLeadingSlash = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  const normalized = withLeadingSlash.replace(/\/+$/, '');
  return normalized || '/api/v1';
}

function isWeakProductionSecret(secret: string): boolean {
  const lower = secret.toLowerCase();
  if (secret.length < MIN_PRODUCTION_SECRET_LENGTH) {
    return true;
  }

  if (new Set(secret).size < MIN_PRODUCTION_SECRET_UNIQUE_CHARS) {
    return true;
  }

  return INSECURE_SECRET_MARKERS.some((marker) => lower.includes(marker));
}

function parseSecret(
  raw: string | undefined,
  envName: 'JWT_ACCESS_SECRET' | 'JWT_REFRESH_SECRET' | 'OTP_HMAC_SECRET',
  devFallback: string,
  nodeEnv: NodeEnv,
): string {
  const trimmed = raw?.trim();
  if (!trimmed) {
    if (nodeEnv === 'production') {
      throw new Error(`${envName} environment variable is required in production.`);
    }
    return devFallback;
  }

  if (nodeEnv === 'production' && isWeakProductionSecret(trimmed)) {
    throw new Error(
      `${envName} is too weak or uses a placeholder value for production (minimum ${MIN_PRODUCTION_SECRET_LENGTH} high-entropy characters required).`,
    );
  }

  return trimmed;
}

function parseJwtDuration(
  raw: string | undefined,
  envName: 'JWT_ACCESS_EXPIRES_IN' | 'JWT_REFRESH_EXPIRES_IN',
  defaultValue: JwtDurationString,
): JwtDurationString {
  const value = raw?.trim() || defaultValue;
  if (!/^[1-9]\d*[smhd]$/.test(value)) {
    throw new Error(
      `Invalid ${envName} "${value}". Expected a positive duration like 15m, 1h, or 7d.`,
    );
  }
  return value as JwtDurationString;
}

function parseIntegerInRange(
  raw: string | undefined,
  envName: string,
  defaultValue: number,
  min: number,
  max: number,
): number {
  const trimmed = raw?.trim();
  if (!trimmed) {
    return defaultValue;
  }

  const parsed = Number(trimmed);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    throw new Error(
      `Invalid ${envName} "${trimmed}". Expected an integer between ${min} and ${max}.`,
    );
  }

  return parsed;
}

function parseCookieSameSite(raw: string | undefined): CookieSameSite {
  const value = (raw?.trim() || 'lax').toLowerCase();
  if ((VALID_SAME_SITE_VALUES as readonly string[]).includes(value)) {
    return value as CookieSameSite;
  }
  throw new Error(
    `Invalid COOKIE_SAME_SITE "${value}". Expected one of: ${VALID_SAME_SITE_VALUES.join(', ')}.`,
  );
}

function parseCookieSecure(
  raw: string | undefined,
  nodeEnv: NodeEnv,
  sameSite: CookieSameSite,
): boolean {
  const trimmed = raw?.trim().toLowerCase();
  let secure: boolean;

  if (!trimmed) {
    secure = nodeEnv === 'production';
  } else if (trimmed === 'true') {
    secure = true;
  } else if (trimmed === 'false') {
    secure = false;
  } else {
    throw new Error(`Invalid COOKIE_SECURE "${raw}". Expected "true" or "false".`);
  }

  if (nodeEnv === 'production' && !secure) {
    throw new Error('COOKIE_SECURE cannot be false in production.');
  }

  if (sameSite === 'none' && !secure) {
    throw new Error('COOKIE_SECURE must be true when COOKIE_SAME_SITE is "none".');
  }

  return secure;
}

function parseCookieDomain(raw: string | undefined): string | undefined {
  const trimmed = raw?.trim();
  if (!trimmed) {
    return undefined;
  }

  if (/[\s/:]/.test(trimmed)) {
    throw new Error(
      `Invalid COOKIE_DOMAIN "${trimmed}". Provide a bare hostname without protocol, path, or port.`,
    );
  }

  return trimmed;
}

function parseCsrfCookieName(raw: string | undefined): string {
  const value = raw?.trim() || 'localshop_csrf';
  if (!/^[A-Za-z0-9_.-]+$/.test(value)) {
    throw new Error(`Invalid CSRF_COOKIE_NAME "${value}".`);
  }
  return value;
}

function parseCsrfHeaderName(raw: string | undefined): string {
  const value = (raw?.trim() || 'x-csrf-token').toLowerCase();
  if (!/^[a-z0-9-]+$/.test(value)) {
    throw new Error(`Invalid CSRF_HEADER_NAME "${value}".`);
  }
  return value;
}

function parseDevOtpOutbox(raw: string | undefined, nodeEnv: NodeEnv): boolean {
  const trimmed = raw?.trim().toLowerCase();
  let enabled = false;

  if (!trimmed || trimmed === 'false') {
    enabled = false;
  } else if (trimmed === 'true') {
    enabled = true;
  } else {
    throw new Error(`Invalid DEV_OTP_OUTBOX "${raw}". Expected "true" or "false".`);
  }

  if (nodeEnv === 'production' && enabled) {
    throw new Error('DEV_OTP_OUTBOX cannot be enabled when NODE_ENV is production.');
  }

  return enabled;
}

/**
 * Parses and validates runtime environment variables from the provided env map.
 */
export function loadEnvConfig(source: NodeJS.ProcessEnv = process.env): EnvConfig {
  const nodeEnv = parseNodeEnv(source.NODE_ENV);

  const jwtAccessSecret = parseSecret(
    source.JWT_ACCESS_SECRET,
    'JWT_ACCESS_SECRET',
    DEV_ACCESS_SECRET_FALLBACK,
    nodeEnv,
  );
  const jwtRefreshSecret = parseSecret(
    source.JWT_REFRESH_SECRET,
    'JWT_REFRESH_SECRET',
    DEV_REFRESH_SECRET_FALLBACK,
    nodeEnv,
  );
  const otpHmacSecret = parseSecret(
    source.OTP_HMAC_SECRET,
    'OTP_HMAC_SECRET',
    DEV_OTP_HMAC_SECRET_FALLBACK,
    nodeEnv,
  );

  if (jwtAccessSecret === jwtRefreshSecret) {
    throw new Error('JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must be distinct values.');
  }

  if (otpHmacSecret === jwtAccessSecret || otpHmacSecret === jwtRefreshSecret) {
    throw new Error('OTP_HMAC_SECRET must be distinct from JWT_ACCESS_SECRET and JWT_REFRESH_SECRET.');
  }

  const otpExpiresInSeconds = parseIntegerInRange(
    source.OTP_EXPIRES_IN_SECONDS,
    'OTP_EXPIRES_IN_SECONDS',
    300,
    60,
    1800,
  );
  const otpResendCooldownSeconds = parseIntegerInRange(
    source.OTP_RESEND_COOLDOWN_SECONDS,
    'OTP_RESEND_COOLDOWN_SECONDS',
    60,
    15,
    600,
  );

  if (otpResendCooldownSeconds >= otpExpiresInSeconds) {
    throw new Error('OTP_RESEND_COOLDOWN_SECONDS must be less than OTP_EXPIRES_IN_SECONDS.');
  }

  const cookieSameSite = parseCookieSameSite(source.COOKIE_SAME_SITE);
  const cookieSecure = parseCookieSecure(source.COOKIE_SECURE, nodeEnv, cookieSameSite);

  return {
    nodeEnv,
    port: parsePort(source.PORT),
    mongodbUri: parseMongoUri(source.MONGODB_URI, nodeEnv),
    frontendUrl: parseFrontendUrl(source.FRONTEND_URL, nodeEnv),
    apiPrefix: parseApiPrefix(source.API_PREFIX),
    jwtAccessSecret,
    jwtRefreshSecret,
    jwtAccessExpiresIn: parseJwtDuration(
      source.JWT_ACCESS_EXPIRES_IN,
      'JWT_ACCESS_EXPIRES_IN',
      '15m',
    ),
    jwtRefreshExpiresIn: parseJwtDuration(
      source.JWT_REFRESH_EXPIRES_IN,
      'JWT_REFRESH_EXPIRES_IN',
      '7d',
    ),
    otpHmacSecret,
    otpExpiresInSeconds,
    otpResendCooldownSeconds,
    otpMaxAttempts: parseIntegerInRange(source.OTP_MAX_ATTEMPTS, 'OTP_MAX_ATTEMPTS', 5, 1, 20),
    cookieSecure,
    cookieSameSite,
    cookieDomain: parseCookieDomain(source.COOKIE_DOMAIN),
    csrfCookieName: parseCsrfCookieName(source.CSRF_COOKIE_NAME),
    csrfHeaderName: parseCsrfHeaderName(source.CSRF_HEADER_NAME),
    devOtpOutbox: parseDevOtpOutbox(source.DEV_OTP_OUTBOX, nodeEnv),
  };
}

/**
 * Validated, centralized runtime environment configuration.
 */
export const env: EnvConfig = loadEnvConfig();
