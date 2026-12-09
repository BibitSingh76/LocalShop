# Frontend Coding Standards

Concise engineering conventions for the LocalShop frontend (`React`, `TypeScript`, `Vite`, `Tailwind CSS v4`, `React Router`, `Axios`, `React Context API`, and `Lucide React`).

## 1. File Organization

Organize `frontend/src/` by technical responsibility and scale into feature folders as modules grow:

- `components/ui/`: Stateless, reusable UI primitives (`Button`, `Badge`).
- `components/common/`: Shared cross-feature components (`BrandLogo`).
- `components/layout/`: Shell regions used by layouts (`Header`, `Footer`).
- `components/<feature>/`: Feature-specific components added when business features are implemented.
- `layouts/`: Route shell wrappers rendering `<Outlet />` (`MainLayout`).
- `pages/`: Route-level page components (`HomePage`, `NotFoundPage`).
- `routes/`: Central React Router route definitions (`AppRoutes`).
- `context/` and `hooks/`: React Context providers (`AppContext`) and custom hooks (`useApp`).
- `services/`: Axios instance (`apiClient`) and domain API service modules.
- `types/`: Shared TypeScript interfaces and type definitions (`api.ts`, `app.ts`).
- `utils/`: Pure helper functions and environment helpers (`env.ts`).

Avoid creating empty placeholder files; add modules only when needed.

## 2. Naming Conventions

- **Components, Layouts, Pages, Contexts**: `PascalCase.tsx` matching the exported symbol (e.g., `BrandLogo.tsx`, `MainLayout.tsx`, `HomePage.tsx`, `AppContext.tsx`).
- **Hooks**: `camelCase.ts` prefixed with `use` (e.g., `useApp.ts`).
- **Services, Utilities, Types**: `camelCase.ts` (e.g., `apiClient.ts`, `env.ts`, `api.ts`).
- **Interfaces and Types**: `PascalCase`; suffix component props with `Props` (e.g., `ButtonProps`, `BadgeProps`).
- **Constants**: `UPPER_SNAKE_CASE` for module-level constants (e.g., `DEFAULT_API_BASE_URL`, `VARIANT_CLASSES`).
- **Exports**: Prefer named exports for components, hooks, services, and utilities; keep default export only on `App.tsx` if required by entry conventions.

## 3. Component Structure

Keep components focused, small, and single-purpose:

1. External imports, then internal imports (with `import type` for type-only imports).
2. Local types/interfaces and static lookup tables/constants outside the render function.
3. Component function with explicit prop destructuring and early returns where applicable.
4. Keep JSX declarative; extract non-trivial rendering blocks or repeated markup into focused components.
5. Keep business logic and raw HTTP calls out of presentational components and pages; delegate to services and custom hooks.

## 4. TypeScript Practices

- Maintain strict compiler settings (`strict: true`, `noUnusedLocals`, `noUnusedParameters`, `noUncheckedSideEffectImports`).
- Never use `any`; use `unknown` for unvalidated external data (such as API error payloads) and narrow with explicit runtime type guards.
- Use `import type` for type-only imports to keep bundling clean.
- Type React children with `ReactNode` and native element extensions with `HTMLAttributes` / `ButtonHTMLAttributes` when building primitives.
- Use `LucideIcon` from `lucide-react` when typing icon references passed as data or props.

## 5. Props and State Management

- Keep component props minimal, explicit, and immutable; provide sensible defaults in destructuring.
- Use local component state (`useState`, `useReducer`) for UI-local state.
- Use React Context API paired with typed custom hooks (`useApp`) for shared cross-cutting application state.
- Memoize context values with `useMemo` and enforce provider boundaries inside custom hooks by throwing a clear error when context is `undefined`.
- Do not introduce external state libraries (such as Redux or TanStack Query) unless approved.

## 6. API Service Conventions

- Route all HTTP requests through the shared `apiClient` in `src/services/apiClient.ts`.
- Read the backend URL from `getApiBaseUrl()` (`VITE_API_BASE_URL` via `import.meta.env`, never hardcoded production URLs or secrets).
- Keep actual `.env` files untracked; document required variables in `frontend/.env.example`.
- Group endpoint calls by domain in `src/services/` (e.g., `authService.ts`, `productService.ts`) returning typed `Promise<ApiResponse<T>>` or unwrapped domain types.

## 7. Error Handling

- Normalize all Axios and unexpected errors into the `ApiError` contract (`status`, `message`, `code`) in `apiClient.ts`.
- Validate unknown error objects with `isApiError` and `isErrorPayload` guards before reading fields.
- Never silently swallow errors; surface clear, user-friendly feedback in UI boundaries and preserve error context for debugging.

## 8. Reusability

- Place generic, unopinionated primitives (`Button`, `Badge`) in `src/components/ui/` using explicit variant/size mappings instead of duplicated inline class strings.
- Share style builders (e.g., `getButtonClasses`) when `<Link>` elements need button appearance while preserving semantic HTML.
- Keep domain assumptions out of `ui/` and `common/` primitives so they remain reusable across Customer, Shopkeeper, and Rider interfaces.

## 9. Accessibility

- Use semantic HTML landmarks (`<header>`, `<nav>`, `<main id="main-content">`, `<footer>`, `<section>`, `<ul>`/`<li>`) and a logical heading hierarchy (`<h1>` -> `<h2>`).
- Provide a skip-to-content link in `MainLayout` for keyboard navigation.
- Include visible `focus-visible` ring styles on all interactive links, buttons, and controls.
- Mark decorative icons with `aria-hidden="true"` and provide `aria-label` on icon-only or brand navigation links.
- Maintain light-theme color contrast, consistent spacing, and responsive breakpoints across mobile and desktop viewports.
