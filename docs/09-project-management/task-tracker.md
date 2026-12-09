# Task Tracker

Active work breakdown, milestone tracking, and implementation status across the LocalShop project.

**Status Legend**: `[x]` Completed & Verified | `[ ]` Pending / Not Started

---

## 1. Project Foundation & Planning Docs (Weeks 1–2)

| Task | Status | Notes / Evidence |
| :--- | :--- | :--- |
| Root workspace structure (`frontend/`, `backend/`, `docs/`, `.gitignore`, `README.md`) | `[x]` | Present in repository; `.gitignore` excludes `.env`, `node_modules/`, `dist/`, and `logs/`. |
| Documentation folder structure & starter Markdown templates | `[x]` | Directories `01-project-overview/`–`09-project-management/` and `diagrams/` created. |
| Overview & requirements docs (`01-project-overview/*`, `02-requirements/*`) | `[ ]` | Currently 3-line starter templates; not documented as completed in repo. |
| Customer, Shopkeeper, and Rider page/dashboard UI specs (`03-ui-ux/`) | `[ ]` | `customer-pages.md`, `shopkeeper-dashboard.md`, `rider-dashboard.md` remain starter templates. |
| System architecture, module design, workflows, and `docs/diagrams/*` | `[ ]` | Markdown files remain starter templates; `docs/diagrams/` directories are empty. |
| Database design (`05-database/*`), API conventions/docs (`api-conventions.md`, `api-documentation.md`) | `[ ]` | Currently 3-line starter templates. |
| Security, testing, deployment, decision log, and change log templates (`07`–`09`) | `[ ]` | `security-plan.md`, `testing-strategy.md`, `test-cases.md`, `deployment-guide.md`, `environment-setup.md`, `backup-recovery.md`, `decision-log.md`, `change-log.md` remain starter templates. |

---

## 2. Week 3 — Frontend, Backend, Integration & Authentication

### Frontend Foundation & Documentation
| Task | Status | Notes / Evidence |
| :--- | :--- | :--- |
| Initialize React + TypeScript + Vite + Tailwind CSS v4 + Router + Axios + Context API | `[x]` | Configured in `frontend/package.json` without Redux or TanStack Query. |
| Implement shared UI primitives, layout, and error boundary | `[x]` | `MainLayout`, `Header`, `Footer`, `Card`, `Input`, `Button`, `Badge`, `Alert`, `LoadingState`, `BrandLogo`, `ErrorBoundary`. |
| Document frontend coding standards, architecture, and UI/UX foundation | `[x]` | Recorded in `frontend-coding-standards.md`, `frontend-architecture.md`, and `ui-ux-specification.md`. |

### Backend & Integration Foundation
| Task | Status | Notes / Evidence |
| :--- | :--- | :--- |
| Initialize Node.js + Express + TypeScript backend & security middleware | `[x]` | Configured in `backend/` with Helmet, CORS, JSON parsing, request logger, 404 & error handlers, env validation. |
| Integrate MongoDB + Mongoose lifecycle & database-aware health endpoint | `[x]` | `backend/src/config/database.ts`, graceful `SIGINT`/`SIGTERM` shutdown, `GET /api/v1/health`. |
| Establish & document standard API response/error contract | `[x]` | Implemented across `backend/src/utils/api.ts` + `frontend/src/services/apiClient.ts` and documented in `docs/06-api/api-standards.md`. |

### Authentication Implementation (Mobile OTP, JWT Cookies, CSRF, RBAC)
| Task | Status | Notes / Evidence |
| :--- | :--- | :--- |
| Auth models & repositories (`User`, `OtpRecord`, `RefreshSession`) | `[x]` | Normalized unique mobile, TTL indexes, atomic OTP attempts/consumption, token-family session tracking. |
| Auth middleware (`authenticate`, `authorize`, `csrfProtection`, `rateLimiter`, `validateRequest`) | `[x]` | Cookie JWT verification, RBAC (`CUSTOMER`, `SHOPKEEPER`, `RIDER`), double-submit CSRF + Origin check, Zod 422 validation, 429 rate limiters. |
| Auth services, controllers & `/api/v1/auth/*` routes | `[x]` | `/otp/request`, `/otp/verify`, `/refresh`, `/logout`, `/logout-all`, `/me`, `/csrf`; customer OTP auto-registration; pre-registered-only staff OTP auth. |
| Frontend auth integration (`apiClient`, `authService`, `AuthContext`, `useAuth`, UI & guards) | `[x]` | CSRF header attachment, single-flight 401 refresh mechanism, `OtpLoginForm`, `LoginPage`, `ProtectedRoute`, `UnauthorizedPage`, auth-aware `Header`. |
| Opt-in local OTP development outbox (`DEV_OTP_OUTBOX`) | `[x]` | `env.ts` + `.env.example` + `DevOtpOutboxSmsAdapter` in `smsService.ts`; defaults `false`, rejects `production`, writes atomically to `backend/logs/dev-otp-outbox.json` without logging plaintext OTPs. |

---

## 3. Week 3 Verification & Testing Status

| Check | Status | Verified Result / Notes |
| :--- | :--- | :--- |
| Frontend TypeScript typecheck (`npm --prefix frontend run typecheck`) | `[x]` | Passed (`tsc --noEmit`, exit code `0`). |
| Frontend production build (`npm --prefix frontend run build`) | `[x]` | Passed (`tsc -b && vite build`, `dist/` built cleanly). |
| Backend TypeScript typecheck (`npm --prefix backend run typecheck`) | `[x]` | Passed (`tsc --noEmit`, exit code `0`). |
| Backend production build (`npm --prefix backend run build`) | `[x]` | Passed (`tsc`, exit code `0`). |
| Backend unit tests (`backend/tests/authServices.test.ts`, `authRoutes.test.ts`) | `[x]` | `20/20` passed across `4` suites via `tsx --test` (includes route/cookie/CSRF checks, auth services, and `DEV_OTP_OUTBOX` tests). |
| Backend MongoDB `rs0` integration tests (`backend/tests/authIntegration.test.ts`) | `[x]` | `7/7` passed against local replica set `rs0` using isolated DB `localshop_auth_integration_test` (includes OTP lifecycle, transactions, refresh rotation/reuse revocation, unique/TTL indexes). |
| Automated frontend test suite | `[ ]` | Not configured (`frontend/package.json` defines `dev`, `build`, `typecheck`, and `preview` only). |

### Browser & End-to-End Authentication Checks
| Check | Status | Notes |
| :--- | :--- | :--- |
| Local development OTP outbox generation (`dev-otp-outbox.json`) | `[x]` | `backend/logs/dev-otp-outbox.json` present in local workspace, confirming dev OTP outbox dispatch execution. |
| Interactive browser OTP request and verification (`OtpLoginForm` -> `/auth/otp/request`, `/auth/otp/verify`) | `[x]` | **PASS** — observed in interactive browser testing. |
| Browser login and Dashboard access | `[x]` | **PASS** — observed in interactive browser testing. |
| Page refresh after login preserves authenticated session (`GET /api/v1/auth/me`) | `[x]` | **PASS** — observed in interactive browser testing; `/auth/me` returns the authenticated user after refresh. |
| Browser logout & post-logout refresh check | `[x]` | **PASS** — observed in interactive browser testing; after logout, page refresh does not restore authenticated access. |
| Browser route protection (`/login`) and role guard (`/unauthorized`) | `[ ]` | Pending independent verification. |
| Browser `logout-all` (`POST /api/v1/auth/logout-all`) | `[ ]` | Pending independent verification. |
| **Live `/auth/refresh` token rotation verification (browser / E2E)** | `[ ]` | **Pending** — not yet independently verified in live browser testing (backend unit and MongoDB integration tests pass). |

---

## 4. Pending Documentation & Next-Stage Tasks

| Task | Status | Notes |
| :--- | :--- | :--- |
| Update root `README.md` (`Development Status` still reflects pre-initialization state) | `[ ]` | Pending. |
| Document implemented auth endpoints in `docs/06-api/api-documentation.md` & `api-conventions.md` | `[ ]` | Pending. |
| Complete Week 1–2 planning/architecture/database/security/deployment templates | `[ ]` | Pending. |
| Production SMS provider selection & configuration (currently development/test adapters only) | `[ ]` | Deferred beyond Week 3 local setup. |
| Week 4+ business modules (Catalog/Categories, Cart/Wishlist, Checkout/Payments, Inventory, Orders, Delivery Tracking, Reviews, Support, Notifications) | `[ ]` | Not started. |
