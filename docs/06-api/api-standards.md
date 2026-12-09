# LocalShop API Standards

Standard HTTP/JSON communication contract shared between the LocalShop React frontend (`frontend/src/services/apiClient.ts`) and Express backend (`backend/src/`).

---

## 1. Base URL & API Prefix

- **API Prefix**: `/api/v1` (configured via `API_PREFIX=/api/v1` in `backend/.env.example` and `VITE_API_BASE_URL=http://localhost:5000/api/v1` in `frontend/.env.example`).
- All API routes are mounted under `/api/v1` (for example, `GET /api/v1/health`).
- Breaking contract changes must increment the major path version (`/api/v2`).

---

## 2. Standard Response Formats

### Success Envelope (`ApiResponse<T>`)

Every JSON success response (except `204 No Content`) returns:

- `success`: `true`
- `message`: Short human-readable summary string
- `data`: Typed payload object, array, or `null`

Implemented on the backend via `sendSuccess` (`backend/src/utils/api.ts`) and typed on both sides via `ApiResponse<T>`.

### Error Envelope (`ApiErrorResponse`)

Every JSON error response returns:

- `success`: `false`
- `message`: Clear, user-safe error summary string
- `code`: Stable machine-readable `ApiErrorCode` string
- `details`: Optional array of structured field validation issues (`ValidationErrorDetail[]`)

In `production`, the backend centralized error handler (`backend/src/middlewares/errorHandler.ts`) never exposes stack traces, database URIs, or internal error messages on `500` responses.

---

## 3. HTTP Status Codes

| Status | Meaning | Standard Usage |
| :--- | :--- | :--- |
| `200` | OK | Successful reads, updates, health checks, or actions returning data. |
| `201` | Created | Resource successfully created. |
| `204` | No Content | Successful deletion or action with no response body. |
| `400` | Bad Request | Malformed JSON, invalid query/path syntax, or unreadable request payload. |
| `401` | Unauthorized | Missing, invalid, or expired authentication credentials. |
| `403` | Forbidden | Authenticated user lacks required role or resource permission. |
| `404` | Not Found | Unknown route or requested resource does not exist. |
| `409` | Conflict | State conflict or duplicate unique resource (e.g., duplicate record or invalid state transition). |
| `422` | Validation Error | Request payload failed field or schema validation rules. |
| `429` | Too Many Requests | Rate limit exceeded. |
| `500` | Internal Server Error | Unexpected unhandled server error. |
| `503` | Service Unavailable | Dependency unavailable or service temporarily unable to handle requests. |

---

## 4. Error Codes

### Backend API Error Codes (`API_ERROR_CODES`)

| Code | Typical HTTP Status | Description |
| :--- | :--- | :--- |
| `BAD_REQUEST` | `400` | Generic malformed request. |
| `INVALID_JSON` | `400` | Request body contains invalid JSON syntax. |
| `UNAUTHORIZED` | `401` | Authentication required or session invalid. |
| `FORBIDDEN` | `403` | Insufficient role or ownership permissions. |
| `NOT_FOUND` | `404` | Endpoint or target entity not found. |
| `CONFLICT` | `409` | Uniqueness or state conflict. |
| `VALIDATION_ERROR` | `422` | Input validation failed; inspect `details`. |
| `TOO_MANY_REQUESTS` | `429` | Rate-limiting threshold reached. |
| `INTERNAL_SERVER_ERROR` | `500` | Unexpected server failure. |
| `SERVICE_UNAVAILABLE` | `503` | Database or upstream dependency unavailable. |

### Frontend Client Transport Codes

Normalized by `normalizeApiError` (`frontend/src/services/apiClient.ts`) when no valid server error response is available:

- `NETWORK_ERROR`: Request failed before receiving an HTTP response (offline/unreachable server).
- `REQUEST_TIMEOUT`: Request exceeded the Axios `15000ms` timeout (`ECONNABORTED`).
- `REQUEST_CANCELED`: Request aborted via `AbortController` (`ERR_CANCELED`).
- `UNKNOWN_ERROR`: Fallback for unmapped HTTP status codes or non-standard errors.

---

## 5. Validation Error Format

Validation failures return HTTP `422` with `code: "VALIDATION_ERROR"` and a `details` array of `ValidationErrorDetail` entries:

- `field`: Dot-delimited field path (e.g., `"email"`, `"address.postalCode"`).
- `message`: Human-readable validation message for that field.
- `code`: Optional machine-readable rule identifier.

---

## 6. Pagination Conventions (Future List APIs)

List endpoints preserve the 3-key top-level `ApiResponse<PaginatedData<T>>` envelope and place items plus metadata inside `data`:

- Query parameters: `page` (1-based, default `1`) and `limit` (page size, bounded server-side).
- Response `data` structure:
  - `items`: `T[]`
  - `pagination`: `{ page, limit, totalItems, totalPages, hasNextPage, hasPrevPage }`

---

## 7. Frontend / Backend Integration Conventions

- **CORS & Credentials**: Backend CORS allows `env.frontendUrl` (`http://localhost:5173` in local dev) with `credentials: true`; frontend `apiClient` sends `withCredentials: true` and JSON `Content-Type` / `Accept` headers.
- **Timeout**: `apiClient` enforces a `15000ms` timeout; pass `AbortSignal` into service calls for cancellation on unmount.
- **Error Handling**: `apiClient` rejects with a normalized `ApiError` (`status`, `message`, `code`, optional `details`, `isNetworkError`). Consumers validate caught values with `isApiError(error)` and treat non-JSON responses safely without unsafe type assertions.
- **State Strategy**: API data is consumed via domain services (`frontend/src/services/`) and React hooks/Context API without Redux or TanStack Query.

---

## 8. Representative JSON Examples

### Health Check Success (`200 OK`)

```json
{
  "success": true,
  "message": "LocalShop API is running.",
  "data": {
    "status": "ok",
    "service": "localshop-backend",
    "environment": "development",
    "timestamp": "2026-12-09T09:30:00.000Z",
    "database": {
      "status": "disconnected",
      "connected": false
    }
  }
}
```

### Resource Created (`201 Created`)

```json
{
  "success": true,
  "message": "Resource created successfully.",
  "data": {
    "id": "6756a1f2c9e1b234567890ab"
  }
}
```

### Paginated List (`200 OK`)

```json
{
  "success": true,
  "message": "Items retrieved successfully.",
  "data": {
    "items": [],
    "pagination": {
      "page": 1,
      "limit": 20,
      "totalItems": 0,
      "totalPages": 0,
      "hasNextPage": false,
      "hasPrevPage": false
    }
  }
}
```

### Validation Error (`422 Validation Error`)

```json
{
  "success": false,
  "message": "Validation failed.",
  "code": "VALIDATION_ERROR",
  "details": [
    {
      "field": "email",
      "message": "Please provide a valid email address."
    },
    {
      "field": "quantity",
      "message": "Quantity must be at least 1."
    }
  ]
}
```

### Route Not Found (`404 Not Found`)

```json
{
  "success": false,
  "message": "Route not found: GET /api/v1/unknown",
  "code": "NOT_FOUND"
}
```

### Internal Server Error (`500 Internal Server Error` in production)

```json
{
  "success": false,
  "message": "Internal server error.",
  "code": "INTERNAL_SERVER_ERROR"
}
```
