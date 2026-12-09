# Roadmap

Phased delivery milestones and planned development stages for LocalShop.

---

## Current Project Snapshot

- **Repository & Documentation Foundation**: Initialized (`frontend/`, `backend/`, `docs/`, `.gitignore`, `README.md`), though most planning/design files under `docs/` remain starter Markdown templates.
- **Current Stage**: Week 3 application and authentication foundation implemented and verified via typechecks, production builds, backend unit tests, and local MongoDB replica-set integration tests.
- **Pending Before Moving to Feature Modules**: Independent live browser verification (including refresh-token rotation verification) and pending documentation updates.

---

## Phase 1: Foundation & Planning Documentation (Weeks 1–2)

### Completed (Supported by Repository Artifacts)
- Root workspace structure created (`frontend/`, `backend/`, `docs/`, `.gitignore`, `README.md`).
- Documentation directory hierarchy and Markdown templates created across `01-project-overview/` through `09-project-management/` and `diagrams/`.
- Initial project decisions reflected in `README.md`: single-shop platform (`LocalShop`), three roles (`Customer`, `Shopkeeper` as single administrator, `Rider`), initial product categories (`Cakes`, `Stationery`), and core technology stack (`React`, `TypeScript`, `Tailwind CSS`, `Node.js`, `Express.js`, `MongoDB`).

### Pending / Template Only (Not Documented as Completed in Repository)
- Populating detailed overview, business/functional/non-functional requirements, and business rules (`01-project-overview/`, `02-requirements/`).
- Populating role-specific UI/UX pages (`customer-pages.md`, `shopkeeper-dashboard.md`, `rider-dashboard.md`), system/module/workflow architecture docs (`system-architecture.md`, `module-design.md`, `workflows.md`), and `docs/diagrams/` assets.
- Populating database design (`05-database/`), API reference/conventions (`api-conventions.md`, `api-documentation.md`), security/testing plans (`07-security-testing/`), deployment/environment/backup guides (`08-deployment/`), and `decision-log.md` / `change-log.md`.

---

## Phase 2: Application & Authentication Foundation (Week 3)

### Completed & Verified in Code/Tests
1. **Frontend Foundation**
   - Initialized `frontend/` with React, TypeScript, Vite, Tailwind CSS v4, React Router, Axios, React Context API, and Lucide React.
   - Built core shell and shared UI primitives (`MainLayout`, `Header`, `Footer`, `Card`, `Input`, `Button`, `Badge`, `Alert`, `LoadingState`, `BrandLogo`, `ErrorBoundary`).
   - Documented frontend architecture and UI baseline in `docs/04-architecture/frontend-coding-standards.md`, `docs/04-architecture/frontend-architecture.md`, and `docs/03-ui-ux/ui-ux-specification.md`.
2. **Backend & API Contract Foundation**
   - Initialized `backend/` modular monolith with Express, TypeScript, Helmet, CORS, request logging, Zod validation, centralized 404/error handling, and environment validation (`backend/src/config/env.ts`).
   - Integrated MongoDB + Mongoose connection lifecycle (`backend/src/config/database.ts`) with graceful shutdown and database-aware `GET /api/v1/health`.
   - Aligned frontend/backend API response and error envelopes in `docs/06-api/api-standards.md`.
3. **Authentication & Security (Mobile OTP Only)**
   - Implemented backend auth across `User`, `OtpRecord`, and `RefreshSession` models, repositories, services (`smsService`, `otpService`, `authService`), middleware (`authenticate`, `authorize`, `csrfProtection`, `rateLimiter`, `validateRequest`), controllers, and `/api/v1/auth/*` routes (`CUSTOMER` OTP signup/login; pre-registered `SHOPKEEPER` and `RIDER` OTP login only).
   - Implemented frontend auth integration (`types/auth.ts`, Axios CSRF & single-flight refresh interceptors in `apiClient.ts`, `authService.ts`, `AuthContext.tsx`, `useAuth.ts`, `OtpLoginForm.tsx`, `LoginPage.tsx`, `ProtectedRoute.tsx`, `UnauthorizedPage.tsx`, and auth controls in `Header.tsx`).
   - Implemented opt-in `DEV_OTP_OUTBOX` development adapter (`DevOtpOutboxSmsAdapter`) writing atomically to `backend/logs/dev-otp-outbox.json` only when `NODE_ENV=development` and `DEV_OTP_OUTBOX=true`, and rejecting `production`.
4. **Automated Build & Test Verification**
   - Frontend `typecheck` and `build` passed.
   - Backend `typecheck` and `build` passed.
   - Backend unit tests (`backend/tests/authServices.test.ts`, `backend/tests/authRoutes.test.ts`) passed (`20/20` tests across `4` suites).
   - Backend MongoDB replica-set (`rs0`) integration tests (`backend/tests/authIntegration.test.ts` on isolated test database) passed (`7/7` tests).

### In Progress / Pending Verification
- **Browser Authentication Verification**: Local development OTP outbox generation (`backend/logs/dev-otp-outbox.json`) has been triggered in development, while interactive browser checks (OTP verification login, reload persistence via `/auth/me`, protected/role route redirects, logout/logout-all, and live **refresh-token rotation verification**) remain pending independent verification.
- **Documentation Updates**: Updating `README.md` status, `docs/06-api/api-documentation.md`, and remaining template docs.

---

## Phase 3: Core Storefront, Operations & Fulfillment (Upcoming — Not Started)

Planned feature modules aligned with `README.md` and `docs/04-architecture/frontend-architecture.md` (not yet implemented):
- Product catalog and category management (`Cakes`, `Stationery`).
- Customer browsing, cart, wishlist, checkout, and payment integration.
- Shopkeeper inventory management, order processing, and rider assignment.
- Rider delivery workflow and customer delivery tracking.
- Product reviews, customer support, and notifications.

---

## Phase 4: Production Readiness & Deployment (Upcoming — Not Started)

- Production SMS provider selection and integration (replacing development-only adapters).
- MongoDB Atlas production cluster setup and environment configuration.
- Multi-instance shared rate-limit storage assessment and security/testing/deployment documentation completion.
