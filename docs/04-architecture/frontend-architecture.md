# Frontend Architecture

Architecture validation and scaling blueprint for the LocalShop frontend (`React`, `TypeScript`, `Vite`, `Tailwind CSS v4`, `React Router`, `Axios`, `React Context API`, and `Lucide React`).

---

## 1. Current Architecture

The initialized frontend resides in `frontend/` and follows a modular, layer-based structure:

- **Entry & App Shell**: `src/main.tsx` mounts `<StrictMode><App /></StrictMode>`; `src/App.tsx` composes `<AppProvider>` around `<AppRoutes />`.
- **Routing & Layouts**: `src/routes/AppRoutes.tsx` configures `<BrowserRouter>` and `<Routes>` using `src/layouts/MainLayout.tsx` (`<Header />`, `<main id="main-content"><Outlet /></main>`, `<Footer />`, and a keyboard skip link).
- **UI & Components**:
  - `src/components/ui/`: Reusable primitives (`Button.tsx`, `Badge.tsx`, plus `getButtonClasses`).
  - `src/components/common/`: Shared brand/cross-feature components (`BrandLogo.tsx`).
  - `src/components/layout/`: Shell regions (`Header.tsx`, `Footer.tsx`).
  - `src/pages/`: Route views (`HomePage.tsx`, `NotFoundPage.tsx`).
- **State & Hooks**: `src/context/AppContext.tsx` exposes memoized application metadata, consumed via `src/hooks/useApp.ts` with a provider boundary guard.
- **API & Configuration**: `src/services/apiClient.ts` configures a centralized Axios instance (`baseURL` from `src/utils/env.ts` via `VITE_API_BASE_URL`, `timeout: 15000`, `withCredentials: true`) and normalizes errors using `isErrorPayload`, `isApiError`, and `normalizeApiError` against `src/types/api.ts`.
- **Tooling**: Strict TypeScript (`tsconfig.json`), Vite + `@tailwindcss/vite` (`vite.config.ts`, `src/index.css`), and `.env.example` without committed `.env` files.

### Validation Summary

- Existing layers cleanly separate UI primitives, layout shells, routing, state, and HTTP transport.
- No structural rewrites or file moves are required to scale into business features.
- Aligned with [frontend-coding-standards.md](file:///d:/Movies/LocalShop/docs/04-architecture/frontend-coding-standards.md).

---

## 2. Recommended Feature Organization

To support all planned LocalShop domains without disrupting existing files, expand incrementally using **domain-grouped subfolders inside the existing layer directories** (and reserve role-specific route subtrees under `pages/` and `layouts/`):

| Domain Module | Components (`src/components/`) | Pages (`src/pages/`) | Services (`src/services/`) | Context / Hooks | Types (`src/types/`) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Authentication** | `components/auth/` | `pages/auth/` | `authService.ts` | `AuthContext.tsx`, `useAuth.ts` | `auth.ts` |
| **Customer** | `components/customer/` | `pages/customer/` | `customerService.ts` | `useCustomerProfile.ts` | `customer.ts` |
| **Products & Categories** | `components/products/` | `pages/customer/` | `productService.ts`, `categoryService.ts` | `useProducts.ts` | `product.ts` |
| **Cart & Wishlist** | `components/cart/` | `pages/customer/` | `cartService.ts`, `wishlistService.ts` | `CartContext.tsx`, `useCart.ts`, `useWishlist.ts` | `cart.ts` |
| **Checkout & Orders** | `components/checkout/`, `components/orders/` | `pages/customer/` | `orderService.ts` | `useOrders.ts` | `order.ts` |
| **Payments** | `components/payments/` | `pages/customer/` | `paymentService.ts` | `usePayment.ts` | `payment.ts` |
| **Inventory** | `components/inventory/` | `pages/shopkeeper/` | `inventoryService.ts` | `useInventory.ts` | `inventory.ts` |
| **Shopkeeper Dashboard** | `components/shopkeeper/` | `pages/shopkeeper/` | `shopkeeperService.ts` | `useShopkeeperDashboard.ts` | `shopkeeper.ts` |
| **Rider Dashboard** | `components/rider/` | `pages/rider/` | `riderService.ts` | `useRiderDeliveries.ts` | `rider.ts` |
| **Delivery Tracking** | `components/delivery/` | `pages/customer/`, `pages/rider/` | `deliveryService.ts` | `useDeliveryTracking.ts` | `delivery.ts` |
| **Reviews & Support** | `components/reviews/`, `components/support/` | `pages/customer/`, `pages/shopkeeper/` | `reviewService.ts`, `supportService.ts` | `useReviews.ts`, `useSupport.ts` | `review.ts`, `support.ts` |
| **Notifications** | `components/notifications/` | Shared / role views | `notificationService.ts` | `NotificationContext.tsx`, `useNotifications.ts` | `notification.ts` |

### Organization Rules

- Keep `components/ui/`, `components/common/`, `components/layout/`, `layouts/`, and `services/apiClient.ts` domain-agnostic.
- Place reusable widgets shared across multiple domains (e.g., product card, status badge wrapper, pagination bar, empty state) in `components/common/` or `components/ui/`.
- Keep domain-specific forms, tables, and panels inside `components/<module>/`.

---

## 3. State Management Strategy

LocalShop uses **React Context API + React built-in hooks** (`useState`, `useReducer`, `useEffect`, `useMemo`, `useCallback`) without Redux, TanStack Query, or other external state libraries.

| State Category | Owner / Mechanism | Scope & Lifecycle | Guidelines |
| :--- | :--- | :--- | :--- |
| **Global Application State** | `AppContext` (`useApp`) | Root (`App.tsx`) | Runtime config (`appName`, `apiBaseUrl`, `isReady`) and app-wide UI feedback (such as toast/banner state). Keep minimal and memoized. |
| **Authentication State** | Future `AuthContext` (`useAuth`) | Root (above `AppRoutes`) | Stores current user identity, active role (`Customer`, `Shopkeeper`, `Rider`), auth initialization status, and sign-in/sign-out handlers. |
| **Cart & Wishlist State** | Future `CartContext` (`useCart`) / `WishlistContext` | Customer/storefront scope (or root if guest cart is supported) | Holds cart items, item counts, wishlist IDs, and mutations synchronized with backend APIs once authenticated. |
| **Local Component State** | `useState` / `useReducer` | Single component or small subtree | Form field values, modal/drawer open flags, active filter tabs, local sort/pagination inputs, and field validation errors. |
| **API Response Data** | Domain custom hooks (`useProducts`, `useOrders`, etc.) or owning Context | Page/feature lifecycle | Store `{ data, isLoading, error: ApiError \| null }` per request; cancel in-flight requests with `AbortController` on unmount or dependency change. |

---

## 4. API Service Strategy

### Axios Client Foundation (`src/services/apiClient.ts`)

- **Centralized Configuration**: Reads `VITE_API_BASE_URL` via `getApiBaseUrl()` in `src/utils/env.ts`, sets `timeout: 15000`, `withCredentials: true`, and JSON headers (`Content-Type`, `Accept`).
- **Typed Contracts**: Uses `ApiResponse<T>` and `ApiError` from `src/types/api.ts`.
- **Error Handling**: Response interceptor normalizes all rejections through `normalizeApiError`, validating unknown payloads with `isErrorPayload` and `isApiError` without unsafe type assertions.

### Future Service Module Conventions

- Create one service file per domain in `src/services/` (e.g., `productService.ts`, `orderService.ts`, `deliveryService.ts`).
- Service modules import `apiClient`, accept typed request DTOs (plus optional `AbortSignal`), and return typed `Promise<T>` or `Promise<ApiResponse<T>>`.
- Components and pages must never call `axios` directly; they call custom hooks or domain services so HTTP details stay isolated.
- When authentication is implemented, handle `401 Unauthorized` session expiration and optional auth header injection in `apiClient` interceptors rather than in individual services.

---

## 5. Route Organization

Keep `src/routes/AppRoutes.tsx` as the route registry, splitting route arrays into modular route files (`publicRoutes.tsx`, `customerRoutes.tsx`, `shopkeeperRoutes.tsx`, `riderRoutes.tsx`) as the route count grows.

### Planned Route Groups

1. **Public Customer Routes** (`MainLayout`)
   - Storefront home, product catalog and category views (`Cakes`, `Stationery`), product detail pages, sign-in/registration pages, public support/info pages, and `*` (`NotFoundPage`).
2. **Customer Protected Routes** (Future `ProtectedRoute` for `Customer` role + `MainLayout` or `CustomerLayout`)
   - Cart and wishlist, checkout and payment confirmation, order history, order detail and live delivery tracking, product reviews, support tickets, profile/addresses, and notifications.
3. **Shopkeeper Protected Routes** (Future `ProtectedRoute` for `Shopkeeper` role + `ShopkeeperLayout`)
   - Single-admin dashboard overview, product and category management, inventory management, order processing and rider assignment, delivery monitoring, review moderation, support ticket handling, and notifications.
4. **Rider Protected Routes** (Future `ProtectedRoute` for `Rider` role + `RiderLayout`)
   - Rider dashboard, assigned deliveries queue, delivery detail and status progression actions, and notifications.

### Route Guard Strategy (Deferred Until Backend Auth)

- Guard protected route trees with a role-aware wrapper component (`ProtectedRoute allowedRoles={[...]}`) and redirect unauthorized or unauthenticated users cleanly.
- Do not implement route guards until backend authentication and session endpoints are available.

---

## 6. Component Responsibility Guidelines

- **`components/ui/`**: Pure visual primitives (`Button`, `Badge`, future `Input`, `Card`, `Modal`). No domain logic, API calls, or route coupling.
- **`components/common/`**: Shared app-level UI (`BrandLogo`, future `EmptyState`, `ErrorAlert`, `Pagination`). No feature-specific mutations.
- **`components/layout/`**: Role-appropriate navigation bars, sidebars, and footers composed by `layouts/`.
- **`components/<module>/`**: Domain UI components receiving typed props and callbacks.
- **`layouts/`**: Structural page shells (`MainLayout`, future `ShopkeeperLayout`, `RiderLayout`) rendering `<Outlet />` and skip-to-content landmarks.
- **`pages/`**: Route entry components that coordinate hooks/services, handle loading/empty/error states, and compose feature components.

---

## 7. Future Scalability Considerations

- **Code Splitting by Role & Route**: Lazy-load `Shopkeeper` and `Rider` layouts/pages using `React.lazy` and `Suspense` so customers do not download admin or rider bundles.
- **Request Cancellation & Race Protection**: Pass `AbortSignal` into service functions from `useEffect` hooks to prevent stale state updates during fast navigation or filter changes.
- **Error Boundaries**: Wrap top-level routes and role layouts with a React `ErrorBoundary` fallback component alongside `ApiError` handling.
- **Form & Validation Consistency**: Keep validation helpers pure inside `src/utils/` so checkout, inventory, and auth forms share predictable validation patterns without heavy dependencies.
- **Environment Hygiene**: Keep all secrets on the backend; expose only public `VITE_*` client configuration documented in `frontend/.env.example`.
