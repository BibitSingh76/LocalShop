# UI/UX Specification

UI foundation guidelines, visual conventions, layout structure, accessibility rules, and implemented shared components for the LocalShop frontend (`React`, `TypeScript`, `Tailwind CSS v4`, and `Lucide React`).

---

## 1. Styling Setup

- Configured with **Tailwind CSS v4** via `@tailwindcss/vite` (`frontend/vite.config.ts`) and `@import "tailwindcss";` (`frontend/src/index.css`).
- Uses a consistent light-theme visual direction across all views without dark-mode overrides.

---

## 2. Color Palette

| Role | Tailwind Classes | Usage |
| :--- | :--- | :--- |
| **Page Canvas** | `bg-slate-50`, `text-slate-900` | Application background and primary ink (`MainLayout`, `ErrorBoundary`). |
| **Surface / Card** | `bg-white`, `border-slate-200`, `shadow-sm` | Elevated containers (`Card`, `Header`, `Footer`). |
| **Primary Action / Brand** | `bg-slate-900`, `text-white`, `hover:bg-slate-800` | Primary buttons (`Button`), `BrandLogo` mark, focus rings (`ring-slate-900`). |
| **Muted / Secondary Text** | `text-slate-600`, `text-slate-500`, `text-slate-700` | Descriptions, hints, footer text, secondary labels. |
| **Success** | `bg-emerald-50`, `border-emerald-200`, `text-emerald-700`/`800` | Online status badges and OTP dispatch confirmation alerts. |
| **Warning** | `bg-amber-50`, `border-amber-200`, `text-amber-800`/`900` | Expired OTP badges, `403` access-denied icon accent, logout revocation warnings. |
| **Error / Danger** | `bg-red-50`, `border-red-200`, `border-red-300`, `text-red-600`/`700` | Validation errors, API error alerts, error boundary alert icon. |
| **Info** | `bg-sky-50`, `border-sky-200`, `text-sky-700`/`900` | Informational `Alert` and `Badge` variants. |

---

## 3. Typography & Spacing

- **Headings**: `text-2xl` to `sm:text-4xl`, `font-bold`, `tracking-tight`, `text-slate-900`.
- **Body & Labels**: `text-sm` to `text-base` with `leading-relaxed` for body copy; `text-sm font-medium` for form labels; `text-xs` for hints, badges, alerts, and footers.
- **Monospace**: `font-mono` for the 6-digit OTP input (`tracking-[0.3em]`) and configured API base URL display.
- **Container & Padding**:
  - Shell max width: `max-w-5xl mx-auto px-4 sm:px-6`.
  - Main content vertical rhythm: `py-8 sm:py-12`.
  - Card padding scale (`Card`): `none`, `sm` (`p-4 sm:p-6`), `md` (`p-6 sm:p-8`), `lg` (`p-6 sm:p-10`).
- **Border Radii**: `rounded-2xl` (cards), `rounded-xl` (alerts and callout panels), `rounded-lg` (buttons, inputs, brand badge), `rounded-full` (badges and status icons).

---

## 4. Layout & Responsive Behavior

- **`MainLayout`** (`frontend/src/layouts/MainLayout.tsx`): Sticky-footer flex column (`flex min-h-screen flex-col`) with `<Header />`, top-aligned `<main id="main-content" className="mx-auto flex w-full max-w-5xl flex-1 flex-col px-4 py-8 sm:px-6 sm:py-12">`, and `<Footer />`.
- **Page Centering**: Standalone single-card routes (`HomePage`, `LoginPage`, `UnauthorizedPage`, `NotFoundPage`, `ProtectedRoute` loading card) opt into centering with `mx-auto my-auto`, keeping `<main>` ready for top-aligned multi-section storefront and listing pages.
- **`Header`** (`frontend/src/components/layout/Header.tsx`): Responsive `flex-wrap` bar displaying `BrandLogo`, `Frontend Online` badge (`hidden sm:inline-flex`), `Sign In` link (hidden while `isInitializing` or already on `/login`), authenticated user identity + role `Badge` + `Logout` button, and a full-width dismissible warning `Alert` if logout revocation fails.
- **`Footer`** (`frontend/src/components/layout/Footer.tsx`): Stacks vertically on mobile (`flex-col`) and aligns horizontally on wider viewports (`sm:flex-row`).

---

## 5. Accessibility Conventions

- **Landmarks & Skip Navigation**: `MainLayout` provides a keyboard-accessible `Skip to main content` link targeting `<main id="main-content">`, alongside `<header>`, `<nav aria-label="Account navigation">`, `<section>`, and `<footer>`.
- **Form Controls (`Input`)**: Generates unique `id` via `useId()` when omitted, binds `<label htmlFor>`, sets `aria-invalid`, and links `aria-describedby` to `-error` or `-hint`.
- **Live Regions & Alerts**: `Alert` uses `role="alert"` (`error`/`warning`) or `role="status"` + `aria-live="polite"` (`info`/`success`) with an accessible dismiss `<button>`. `LoadingState` and session-checking views expose `role="status"` and `aria-live="polite"`.
- **Focus & Icons**: Interactive controls (`Button`, `getButtonClasses` links, `BrandLogo`, `Input`, `Alert` dismiss button) use `focus-visible` ring styles; decorative Lucide icons are marked `aria-hidden="true"`.

---

## 6. Implemented Reusable Components

- **`Button` & `getButtonClasses`** (`frontend/src/components/ui/Button.tsx`): Variants `primary`, `secondary`, `ghost`; sizes `sm`, `md`.
- **`Badge`** (`frontend/src/components/ui/Badge.tsx`): Variants `neutral`, `success`, `warning`, `danger`, `info`.
- **`Card`** (`frontend/src/components/ui/Card.tsx`): Polymorphic (`div`, `section`, `article`) with padding `none`, `sm`, `md`, `lg`.
- **`Input`** (`frontend/src/components/ui/Input.tsx`): Labeled input with `hint`, `error`, and optional `leadingIcon`.
- **`Alert`** (`frontend/src/components/common/Alert.tsx`): Variants `info`, `success`, `warning`, `error`, plus optional `onDismiss` and `dismissLabel`.
- **`LoadingState`** (`frontend/src/components/common/LoadingState.tsx`): Spinner + configurable status message.
- **`BrandLogo`** (`frontend/src/components/common/BrandLogo.tsx`): Text-based `LocalShop` mark with `Store` icon.
- **`ErrorBoundary`** (`frontend/src/components/common/ErrorBoundary.tsx`): Class-based React error boundary wrapping routes in `AppRoutes.tsx` with customer-safe fallback messaging and `Try again` / `Go to Home` recovery actions.
- **`OtpLoginForm`** (`frontend/src/components/auth/OtpLoginForm.tsx`): Two-step mobile OTP form (no role selector) with cooldown and expiry countdowns.

---

## 7. Deferred Components

The following UI components and layouts are intentionally deferred until feature implementation begins:

- `EmptyState` (for empty product, cart, order, and delivery lists)
- `Modal` / `Dialog`, `Toast` notification system, `Pagination`, `DataTable`, and `Select` / `Dropdown`
- Role-specific layouts and dashboards (`Customer`, `Shopkeeper`, and `Rider` screens)
