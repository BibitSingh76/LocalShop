import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { describe, it } from 'node:test';
import cookieParser from 'cookie-parser';
import express, { type CookieOptions, type NextFunction, type Request, type Response } from 'express';
import { createAuthController } from '../src/controllers/authController.js';
import { errorHandler } from '../src/middlewares/errorHandler.js';
import { notFoundHandler } from '../src/middlewares/notFoundHandler.js';
import { createRateLimiter } from '../src/middlewares/rateLimiter.js';
import { authRouter, createAuthRouter } from '../src/routes/authRoutes.js';
import { apiRouter } from '../src/routes/index.js';
import type { AuthService } from '../src/services/authService.js';
import type { AuthenticatedUser } from '../src/types/auth.js';
import { AppError } from '../src/utils/AppError.js';
import { ACCESS_TOKEN_COOKIE_NAME, REFRESH_TOKEN_COOKIE_NAME } from '../src/utils/cookies.js';

interface RecordedCookieOp {
  name: string;
  value?: string;
  options: CookieOptions;
}

interface DispatchResult {
  statusCode: number;
  body: Record<string, unknown>;
  setCookies: RecordedCookieOp[];
  clearedCookies: RecordedCookieOp[];
}

function createMockAuthService(overrides: Partial<AuthService> = {}): AuthService {
  const defaultUser: AuthenticatedUser = {
    id: '000000000000000000000001',
    mobile: '+919876543210',
    role: 'CUSTOMER',
  };

  return {
    async requestOtp({ mobile }) {
      return {
        mobile,
        role: 'CUSTOMER',
        expiresInSeconds: 300,
        resendCooldownSeconds: 60,
      };
    },
    async authenticateWithOtp() {
      return {
        user: defaultUser,
        tokens: {
          accessToken: 'raw-access-jwt-secret-value',
          refreshToken: 'raw-refresh-jwt-secret-value',
        },
      };
    },
    async refreshAuthSession() {
      return {
        user: defaultUser,
        tokens: {
          accessToken: 'rotated-access-jwt-secret-value',
          refreshToken: 'rotated-refresh-jwt-secret-value',
        },
      };
    },
    async logoutCurrentSession() {
      return { revoked: true };
    },
    async logoutAllSessions() {
      return { revokedCount: 2 };
    },
    async getAuthenticatedUser() {
      return defaultUser;
    },
    ...overrides,
  };
}

async function dispatchToApp(
  app: express.Express,
  options: {
    method: 'GET' | 'POST';
    url: string;
    headers?: Record<string, string>;
    cookies?: Record<string, string>;
    body?: unknown;
  },
): Promise<DispatchResult> {
  const normalizedHeaders: Record<string, string> = Object.fromEntries(
    Object.entries(options.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v]),
  );
  if (options.cookies && Object.keys(options.cookies).length > 0) {
    normalizedHeaders.cookie = Object.entries(options.cookies)
      .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
      .join('; ');
  }

  const req = Object.assign(new EventEmitter(), Object.create(express.request)) as Request & {
    ip?: string;
    body?: unknown;
  };
  req.method = options.method;
  req.url = options.url;
  req.originalUrl = options.url;
  req.headers = normalizedHeaders;
  req.body = options.body ?? {};
  Object.defineProperty(req, 'ip', { value: '127.0.0.1', configurable: true });
  req.get = ((name: string) => normalizedHeaders[name.toLowerCase()]) as Request['get'];
  req.header = req.get;

  const setCookies: RecordedCookieOp[] = [];
  const clearedCookies: RecordedCookieOp[] = [];
  const headersMap = new Map<string, string | string[]>();
  let statusCode = 200;
  let responseBody: Record<string, unknown> = {};

  return new Promise<DispatchResult>((resolve, reject) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      resolve({
        statusCode,
        body: responseBody,
        setCookies,
        clearedCookies,
      });
    };

    const res = Object.assign(new EventEmitter(), Object.create(express.response)) as Response & {
      headersSent: boolean;
    };
    res.headersSent = false;
    res.statusCode = 200;
    res.locals = {};
    res.status = ((code: number) => {
      statusCode = code;
      res.statusCode = code;
      return res;
    }) as Response['status'];
    res.setHeader = ((name: string, val: string | number | readonly string[]) => {
      headersMap.set(name.toLowerCase(), Array.isArray(val) ? [...val] : String(val));
      return res;
    }) as Response['setHeader'];
    res.getHeader = ((name: string) => headersMap.get(name.toLowerCase())) as Response['getHeader'];
    res.append = ((field: string, val?: string | string[]) => {
      const existing = headersMap.get(field.toLowerCase());
      const next = Array.isArray(val) ? val : val ? [val] : [];
      if (Array.isArray(existing)) {
        headersMap.set(field.toLowerCase(), [...existing, ...next]);
      } else if (typeof existing === 'string') {
        headersMap.set(field.toLowerCase(), [existing, ...next]);
      } else {
        headersMap.set(field.toLowerCase(), next);
      }
      return res;
    }) as Response['append'];
    res.cookie = ((name: string, value: unknown, opts: CookieOptions = {}) => {
      setCookies.push({ name, value: String(value), options: opts });
      return res;
    }) as Response['cookie'];
    res.clearCookie = ((name: string, opts: CookieOptions = {}) => {
      clearedCookies.push({ name, options: opts });
      return res;
    }) as Response['clearCookie'];
    res.json = ((payload: unknown) => {
      responseBody = payload as Record<string, unknown>;
      res.headersSent = true;
      finish();
      return res;
    }) as Response['json'];
    res.send = ((payload: unknown) => {
      if (typeof payload === 'object' && payload !== null) {
        responseBody = payload as Record<string, unknown>;
      }
      res.headersSent = true;
      finish();
      return res;
    }) as Response['send'];

    app(req, res, (err?: unknown) => {
      if (err) {
        reject(err);
        return;
      }
      finish();
    });
  });
}

function buildTestApp(options?: {
  service?: AuthService;
  authenticatedUser?: AuthenticatedUser | null;
  refreshLimit?: number;
}) {
  const service = options?.service ?? createMockAuthService();
  const controller = createAuthController(service);

  const authMiddleware = (req: Request, _res: Response, next: NextFunction): void => {
    if (!options?.authenticatedUser) {
      next(new AppError('Authentication required.', 401, 'UNAUTHORIZED'));
      return;
    }
    req.user = options.authenticatedUser;
    next();
  };

  const router = createAuthRouter({
    controller,
    authenticateMiddleware: authMiddleware,
    otpRequestLimiter: createRateLimiter({ windowMs: 60_000, limit: 20, message: 'Too many OTP requests.' }),
    otpVerifyLimiter: createRateLimiter({ windowMs: 60_000, limit: 20, message: 'Too many OTP attempts.' }),
    refreshLimiter: createRateLimiter({
      windowMs: 60_000,
      limit: options?.refreshLimit ?? 20,
      message: 'Too many refresh requests.',
    }),
  });

  const testApp = express();
  testApp.use(cookieParser());
  testApp.use('/api/v1/auth', router);
  testApp.use(notFoundHandler);
  testApp.use(errorHandler);
  return testApp;
}

describe('authRoutes middleware and mounting checks', () => {
  it('mounts /health and /auth once each under apiRouter without duplicates', () => {
    const layers = apiRouter.stack.filter((layer) => layer.name === 'router');
    assert.equal(layers.length, 2);

    const routeLayers = authRouter.stack
      .filter((layer) => layer.route)
      .map((layer) => ({
        path: layer.route!.path,
        methods: Object.keys((layer.route as unknown as { methods: Record<string, boolean> }).methods),
        middlewares: layer.route!.stack.map((s) => s.name),
      }));

    assert.equal(routeLayers.length, 7);

    const byKey = new Map(routeLayers.map((r) => [`${r.methods[0].toUpperCase()} ${r.path}`, r.middlewares]));
    assert.ok(byKey.has('POST /otp/request'));
    assert.ok(byKey.has('POST /otp/verify'));
    assert.ok(byKey.has('POST /refresh'));
    assert.ok(byKey.has('POST /logout'));
    assert.ok(byKey.has('POST /logout-all'));
    assert.ok(byKey.has('GET /me'));
    assert.ok(byKey.has('GET /csrf'));

    assert.equal(byKey.get('POST /refresh')?.includes('csrfProtection'), true);
    assert.equal(byKey.get('POST /logout')?.[0], 'authenticate');
    assert.equal(byKey.get('POST /logout')?.[1], 'csrfProtection');
    assert.equal(byKey.get('POST /logout-all')?.[0], 'authenticate');
    assert.equal(byKey.get('POST /logout-all')?.[1], 'csrfProtection');
    assert.equal(byKey.get('GET /me')?.[0], 'authenticate');
    assert.equal(byKey.get('POST /otp/request')?.includes('csrfProtection'), false);
    assert.equal(byKey.get('POST /otp/verify')?.includes('csrfProtection'), false);
  });
});

describe('authController and authRoutes unit tests', () => {
  it('handles public POST /otp/request without revealing role or trusting body.role', async () => {
    let receivedInput: { mobile: string; role?: string } | undefined;
    const service = createMockAuthService({
      async requestOtp(input) {
        receivedInput = input;
        return {
          mobile: '+919000000001',
          role: 'SHOPKEEPER',
          expiresInSeconds: 300,
          resendCooldownSeconds: 60,
        };
      },
    });
    const app = buildTestApp({ service });

    const res = await dispatchToApp(app, {
      method: 'POST',
      url: '/api/v1/auth/otp/request',
      body: { mobile: '+919000000001', role: 'SHOPKEEPER' },
    });

    assert.equal(res.statusCode, 200);
    assert.equal(receivedInput?.role, undefined);
    assert.equal(res.body.success, true);
    const data = res.body.data as Record<string, unknown>;
    assert.equal('role' in data, false);
    assert.equal(data.mobile, '+919000000001');
    assert.equal(data.expiresInSeconds, 300);
    assert.equal(data.resendCooldownSeconds, 60);
  });

  it('rejects invalid OTP payloads with 422 VALIDATION_ERROR', async () => {
    const app = buildTestApp();
    const res = await dispatchToApp(app, {
      method: 'POST',
      url: '/api/v1/auth/otp/verify',
      body: { mobile: '123', otp: 'abc' },
    });

    assert.equal(res.statusCode, 422);
    assert.equal(res.body.success, false);
    assert.equal(res.body.code, 'VALIDATION_ERROR');
    assert.equal(Array.isArray(res.body.details), true);
  });

  it('sets HttpOnly auth cookies and CSRF cookie on verify without exposing raw tokens in JSON', async () => {
    let receivedVerifyInput: { mobile: string; otp: string; role?: string } | undefined;
    const service = createMockAuthService({
      async authenticateWithOtp(input) {
        receivedVerifyInput = input;
        return {
          user: { id: 'u1', mobile: '+919876543210', role: 'CUSTOMER' },
          tokens: {
            accessToken: 'secret-access-token',
            refreshToken: 'secret-refresh-token',
          },
        };
      },
    });
    const app = buildTestApp({ service });

    const res = await dispatchToApp(app, {
      method: 'POST',
      url: '/api/v1/auth/otp/verify',
      body: { mobile: '+919876543210', otp: '123456', role: 'SHOPKEEPER' },
    });

    assert.equal(res.statusCode, 200);
    assert.equal(receivedVerifyInput?.role, undefined);
    const serialized = JSON.stringify(res.body);
    assert.equal(serialized.includes('secret-access-token'), false);
    assert.equal(serialized.includes('secret-refresh-token'), false);

    assert.equal(res.setCookies.length, 3);
    const accessCookie = res.setCookies.find((c) => c.name === ACCESS_TOKEN_COOKIE_NAME);
    const refreshCookie = res.setCookies.find((c) => c.name === REFRESH_TOKEN_COOKIE_NAME);
    const csrfCookie = res.setCookies.find((c) => c.name === 'localshop_csrf');

    assert.equal(accessCookie?.options.httpOnly, true);
    assert.equal(accessCookie?.options.path, '/api/v1');
    assert.equal(refreshCookie?.options.httpOnly, true);
    assert.equal(refreshCookie?.options.path, '/api/v1/auth');
    assert.equal(csrfCookie?.options.httpOnly, false);
    assert.equal(csrfCookie?.options.path, '/');
    assert.equal((res.body.data as { csrfToken: string }).csrfToken, csrfCookie?.value);
  });

  it('does not set partial cookies when verify or refresh fails', async () => {
    const failingService = createMockAuthService({
      async authenticateWithOtp() {
        throw new AppError('Invalid or expired OTP.', 401, 'UNAUTHORIZED');
      },
      async refreshAuthSession() {
        throw new AppError('Invalid or expired refresh session.', 401, 'UNAUTHORIZED');
      },
    });
    const app = buildTestApp({ service: failingService });

    const verifyFail = await dispatchToApp(app, {
      method: 'POST',
      url: '/api/v1/auth/otp/verify',
      body: { mobile: '+919876543210', otp: '123456' },
    });
    assert.equal(verifyFail.statusCode, 401);
    assert.equal(verifyFail.setCookies.length, 0);

    const refreshFail = await dispatchToApp(app, {
      method: 'POST',
      url: '/api/v1/auth/refresh',
      headers: { origin: 'http://localhost:5173', 'x-csrf-token': 'csrf-1' },
      cookies: { localshop_csrf: 'csrf-1', [REFRESH_TOKEN_COOKIE_NAME]: 'bad-refresh' },
    });
    assert.equal(refreshFail.statusCode, 401);
    assert.equal(refreshFail.setCookies.length, 0);
  });

  it('enforces CSRF and rate limit on POST /refresh and rotates cookies without exposing raw tokens', async () => {
    const app = buildTestApp({ refreshLimit: 2 });

    // Missing CSRF -> 403
    const noCsrf = await dispatchToApp(app, {
      method: 'POST',
      url: '/api/v1/auth/refresh',
      headers: { origin: 'http://localhost:5173' },
      cookies: { [REFRESH_TOKEN_COOKIE_NAME]: 'old-refresh' },
    });
    assert.equal(noCsrf.statusCode, 403);

    // Valid CSRF + refresh cookie -> 200 + rotated cookies
    const ok = await dispatchToApp(app, {
      method: 'POST',
      url: '/api/v1/auth/refresh',
      headers: { origin: 'http://localhost:5173', 'x-csrf-token': 'csrf-ok' },
      cookies: { localshop_csrf: 'csrf-ok', [REFRESH_TOKEN_COOKIE_NAME]: 'old-refresh' },
    });
    assert.equal(ok.statusCode, 200);
    assert.equal(JSON.stringify(ok.body).includes('rotated-access-jwt-secret-value'), false);
    assert.equal(JSON.stringify(ok.body).includes('rotated-refresh-jwt-secret-value'), false);
    assert.equal(ok.setCookies.length, 3);

    // 3rd request hits refreshRateLimiter -> 429
    const limited = await dispatchToApp(app, {
      method: 'POST',
      url: '/api/v1/auth/refresh',
      headers: { origin: 'http://localhost:5173', 'x-csrf-token': 'csrf-ok' },
      cookies: { localshop_csrf: 'csrf-ok', [REFRESH_TOKEN_COOKIE_NAME]: 'old-refresh' },
    });
    assert.equal(limited.statusCode, 429);
    assert.equal(limited.body.code, 'TOO_MANY_REQUESTS');
  });

  it('protects /me, /logout, and /logout-all and clears cookies with matching paths', async () => {
    const unauthApp = buildTestApp({ authenticatedUser: null });
    const unauthMe = await dispatchToApp(unauthApp, { method: 'GET', url: '/api/v1/auth/me' });
    assert.equal(unauthMe.statusCode, 401);

    const authedUser: AuthenticatedUser = { id: 'u-shop', mobile: '+919000000001', role: 'SHOPKEEPER' };
    let loggedOutToken: string | undefined;
    let loggedOutAllUserId: string | undefined;
    const service = createMockAuthService({
      async getAuthenticatedUser() {
        return authedUser;
      },
      async logoutCurrentSession(token) {
        loggedOutToken = token;
        return { revoked: true };
      },
      async logoutAllSessions(userId) {
        loggedOutAllUserId = userId;
        return { revokedCount: 3 };
      },
    });
    const app = buildTestApp({ service, authenticatedUser: authedUser });

    const csrfRes = await dispatchToApp(app, { method: 'GET', url: '/api/v1/auth/csrf' });
    assert.equal(csrfRes.statusCode, 200);
    const issuedCsrf = (csrfRes.body.data as { csrfToken: string }).csrfToken;
    assert.equal(csrfRes.setCookies[0].name, 'localshop_csrf');

    const meRes = await dispatchToApp(app, { method: 'GET', url: '/api/v1/auth/me' });
    assert.equal(meRes.statusCode, 200);
    assert.deepEqual((meRes.body.data as { user: AuthenticatedUser }).user, authedUser);

    // Logout without CSRF fails with 403 and does not clear cookies
    const logoutNoCsrf = await dispatchToApp(app, {
      method: 'POST',
      url: '/api/v1/auth/logout',
      headers: { origin: 'http://localhost:5173' },
    });
    assert.equal(logoutNoCsrf.statusCode, 403);
    assert.equal(logoutNoCsrf.clearedCookies.length, 0);

    // Logout with CSRF succeeds and clears cookies with matching paths
    const logoutOk = await dispatchToApp(app, {
      method: 'POST',
      url: '/api/v1/auth/logout',
      headers: { origin: 'http://localhost:5173', 'x-csrf-token': issuedCsrf },
      cookies: { localshop_csrf: issuedCsrf, [REFRESH_TOKEN_COOKIE_NAME]: 'refresh-cookie-val' },
    });
    assert.equal(logoutOk.statusCode, 200);
    assert.equal(loggedOutToken, 'refresh-cookie-val');
    assert.equal(logoutOk.clearedCookies.length, 3);
    assert.equal(
      logoutOk.clearedCookies.find((c) => c.name === ACCESS_TOKEN_COOKIE_NAME)?.options.path,
      '/api/v1',
    );
    assert.equal(
      logoutOk.clearedCookies.find((c) => c.name === REFRESH_TOKEN_COOKIE_NAME)?.options.path,
      '/api/v1/auth',
    );
    assert.equal(
      logoutOk.clearedCookies.find((c) => c.name === 'localshop_csrf')?.options.path,
      '/',
    );

    const logoutAllOk = await dispatchToApp(app, {
      method: 'POST',
      url: '/api/v1/auth/logout-all',
      headers: { origin: 'http://localhost:5173', 'x-csrf-token': issuedCsrf },
      cookies: { localshop_csrf: issuedCsrf },
    });
    assert.equal(logoutAllOk.statusCode, 200);
    assert.equal(loggedOutAllUserId, 'u-shop');
    assert.equal((logoutAllOk.body.data as { revokedCount: number }).revokedCount, 3);
    assert.equal(logoutAllOk.clearedCookies.length, 3);
  });
});
