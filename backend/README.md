# Orvexa backend handoff

The React workspace is currently a demo prototype. It initializes from `frontend/src/data/seed.js` and keeps edits in memory. It has no production API, server persistence, or server authentication yet. Do not deploy the demo account data as a production identity store.

## Frontend integration contract

Use `VITE_API_BASE_URL` as the API origin. The frontend should restore the signed-in session before rendering protected routes, then load the current workspace. Recommended endpoints:

| Method | Route | Purpose |
| --- | --- | --- |
| `GET` | `/api/session` | Restore the current session; return `401` when signed out |
| `POST` | `/api/auth/login` | Validate credentials and create a session |
| `POST` | `/api/auth/logout` | Revoke the current session |
| `GET` | `/api/workspace` | Load workspace data and the authenticated user's effective permissions |
| `PATCH` | `/api/users/:id` | Update profile, role, active state, or reporting line |
| `POST` | `/api/projects` | Create a project |
| `PATCH` / `DELETE` | `/api/projects/:id` | Update or archive a project |
| `POST` | `/api/tasks` | Create a task |
| `PATCH` / `DELETE` | `/api/tasks/:id` | Update or archive a task |
| `POST` | `/api/tasks/:id/attachments` | Request an upload target and persist file metadata |

The workspace response should include `cfg`, `users` (never password hashes), `projects`, `tasks`, `perm`, `notif`, `alog`, `sf`, `req`, and `arc`, or a documented equivalent. Role and record authorization must be enforced by the API for every request. Browser checks are only for presentation.

## Security requirements

- Store password hashes server-side with a modern password hashing algorithm. Never return hashes or temporary credentials in workspace responses.
- Use an `HttpOnly`, `Secure`, `SameSite` session cookie. Protect cookie-authenticated writes against CSRF. Do not persist session tokens in `localStorage`.
- Issue password resets and temporary credentials through a backend-controlled, expiring flow. The frontend's Web Crypto password generator is demo behavior only.
- Enforce role permissions, ownership, active-user status, and archive rules in the backend. Treat every submitted ID and role as untrusted.
- Validate upload authorization, file size/type, storage keys, and download access on the server. Prefer signed upload/download URLs.

## Loading, saves, retries, and recovery

- Startup sequence: show a loading state while calling `GET /api/session`; when authenticated, call `GET /api/workspace`; otherwise show sign-in. Do not briefly render seeded or protected data while session restoration is pending.
- Give read requests a bounded retry with backoff for network errors and `5xx` responses. Do not retry authentication failures or validation errors.
- For writes, show pending/success/failure feedback. Roll back optimistic UI changes or reload the affected record after a failed save. Retry a write only with an idempotency key so a timeout cannot create duplicates.
- Use a consistent error response such as `{ "error": { "code": "VALIDATION_FAILED", "message": "...", "fields": {}, "requestId": "..." } }`. Display actionable messages and log the request ID without exposing server internals.
- Return `401` for expired sessions, `403` for denied actions, `404` for missing records, `409` for stale/conflicting updates, and `422` for validation errors. The frontend should restore the sign-in state on `401` and refresh or explain conflicts on `409`.
- Keep the current route in the URL, but restore it only after the user's session and page permission are confirmed.

## Development modes

- `npm run dev` enables the local demo account flow for frontend development.
- Production builds disable demo sign-in. Set `VITE_DEMO_MODE=true` only for an isolated demo deployment; never set it for a real workspace.
- Before production, connect the API contract above, remove demo seed credentials from delivered assets, and verify session expiry, role denial, failed saves, and upload failures end to end.
