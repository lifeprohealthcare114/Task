# Orvexa API and Supabase

This directory contains the Node.js API, Supabase migrations, and backend checks. The React app uses this API when `VITE_API_BASE_URL` is set. No project credentials are included.

## Requirements

- Node.js 22.13 or later
- A Supabase project with Auth, Postgres, and private Storage
- A verified email provider configured in Supabase Auth before inviting real users

## Supabase setup

1. Copy `backend/.env.example` to `backend/.env` and enter the Supabase project URL, anon key, service role key, and a generated session encryption key. The service role key is server-only; never use it in a `VITE_` variable or browser code.
2. Apply both files in `backend/supabase/migrations/` in filename order. In the Supabase SQL Editor, run `202611060001_initial_schema.sql` first and then `202611060002_record_level_storage.sql`. With the Supabase CLI, run these commands from `backend/`:

   ```sh
   supabase login
   supabase link --project-ref YOUR_PROJECT_REF
   supabase db push --remote
   ```
3. Configure the Supabase Auth site URL and allowed redirect URLs for the frontend. Set the minimum password length to at least 12, choose the email confirmation policy, and configure SMTP before sending invitations or password reset emails.
4. Copy `frontend/.env.example` to `frontend/.env.local` and set `VITE_API_BASE_URL` to the API origin. Set `APP_ORIGINS` on the backend to the exact frontend origin. For separate frontend and API sites, use HTTPS and `SESSION_COOKIE_SAME_SITE=none`.

Generate a session key with:

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"
```

The project has no development database credentials or production seed users. The first signed-in account that creates a workspace becomes its Admin. Admins add real colleagues from **Users**; Supabase sends each person an invitation so they can set their own password.

## Run locally

In `backend/`:

```sh
npm ci
npm run dev
```

In `frontend/`:

```sh
npm ci
npm run dev
```

The backend can start without Supabase values so `/health/live` works; authenticated API routes stay unavailable until the environment is configured. `/health/ready` reports whether the database is reachable.

## Production deployment

The API includes a production Dockerfile. Build it from the `backend/` directory with `docker build -t orvexa-api .`, then deploy it with the environment values in `.env.example`. Set `NODE_ENV=production`, `APP_ORIGINS` to the deployed frontend origin, use HTTPS, and set `SESSION_COOKIE_SAME_SITE=none` when the sites are cross-site. The container exposes port 3000 and provides a liveness health check at `/health/live`; use `/health/ready` for readiness checks.

Build the frontend with `npm run build` from `frontend/` and publish `frontend/dist` on a static host. Configure `VITE_API_BASE_URL` to the public API origin at build time. `VITE_DEMO_MODE` must be unset for production. Confirm the host preserves single-page-app fallback routing and does not cache authenticated API responses.

Before inviting users, test sign-up, email confirmation, password reset, invite acceptance, session renewal, file upload/download, and workspace access with non-admin roles against the deployed Supabase project. Enable Supabase backups and point-in-time recovery appropriate to the business data before launch.

## API routes

| Method | Route | Purpose |
| --- | --- | --- |
| `POST` | `/api/auth/register` | Create an Auth account |
| `POST` | `/api/auth/login` | Sign in and issue an encrypted HttpOnly cookie |
| `POST` | `/api/auth/confirm-email` | Complete an email confirmation |
| `POST` | `/api/auth/accept-invite` | Accept an invitation or reset link and set a password |
| `POST` | `/api/auth/logout` | Revoke the session and clear the cookie |
| `GET` | `/api/auth/session` | Restore the signed-in user and workspace context |
| `POST` | `/api/auth/password-reset` | Send a password reset email without account enumeration |
| `PUT` | `/api/auth/password` | Change the signed-in user's password |
| `POST` | `/api/workspace` | Create the first workspace |
| `GET` | `/api/workspace` | Load the role-scoped workspace snapshot |
| `GET` | `/api/workspace/version` | Check the latest workspace revision |
| `PUT` | `/api/workspace` | Save cross-cutting workspace changes |
| `GET` | `/api/workspace/audit` | Read audit events |
| `GET`, `POST`, `PATCH`, `DELETE` | `/api/projects` | List, create, update, and archive projects |
| `GET`, `POST`, `PATCH`, `DELETE` | `/api/tasks` | List, create, update, and archive tasks |
| `POST` | `/api/projects/:id/restore` | Restore an archived project and its tasks (Admin) |
| `POST` | `/api/tasks/:id/restore` | Restore an archived task (Admin) |
| `GET`, `PATCH`, `DELETE` | `/api/employees` | List, update, and archive workspace members |
| `GET`, `PATCH` | `/api/employees/me` | Read and update the signed-in member profile |
| `POST` | `/api/employees/invitations` | Invite a workspace member (Admin) |
| `POST` | `/api/employees/:id/password-reset` | Send a member password reset (Admin) |
| `GET`, `PATCH` | `/api/settings` | Read and update workspace settings |
| `GET`, `PATCH` | `/api/roles` | Read and update role permissions |
| `GET` | `/api/activity` | Read role-scoped activity |
| `GET` | `/api/reports/summary` | Read project, task, workload, and member totals |
| `POST` | `/api/tasks/:taskId/attachments` | Create a signed private upload |
| `POST` | `/api/tasks/:taskId/attachments/:attachmentId/complete` | Verify and link an uploaded file |
| `GET` | `/api/tasks/:taskId/attachments/:attachmentId/download` | Create a short-lived private download URL |

Project, task, and member lists accept `page`, `pageSize`, `q`, and `includeArchived` where applicable. `/api/users` remains an alias for `/api/employees`.

## Storage and concurrency

The migrations create Auth profiles, workspace membership, row-versioned project/task/member records, workspace settings, audit events, attachment metadata, indexes, RLS policies, and the private `task-attachments` bucket. The browser has no direct table access. The API verifies each Supabase session, resolves active membership, applies role scoping, validates references and permissions, and uses the server-only key for transactional writes.

Project, task, and member writes use `If-Record-Match` row versions and are applied atomically with audit events. Settings and other shared workspace data use `If-Match` document versions. A stale write returns `409 VERSION_CONFLICT`; the client asks the user to reload instead of overwriting newer data. The document stores smaller shared collections while the high-change project, task, and member records have dedicated rows.

RLS is enabled on application tables and browser roles cannot access them directly. Admins manage the workspace; Managers are scoped to their department and managed projects, with creation, assignment, and approvals limited by configured permissions; Employees can update assigned tasks and request extensions; CEOs can approve configured requests and update personal settings. One Auth user belongs to one workspace in the current UI; workspace switching is not implemented.

Responses use private no-store caching. The app restores data on session start and checks the audit revision every 30 seconds while the page is visible. Errors use `{ error: { code, message, fields?, requestId } }`; request IDs are included in server logs for support.

## Checks

```sh
npm run check
```

This runs backend linting and the Node test suite. Frontend lint/build checks are available with `npm run check` in `frontend/`. A real Supabase project is needed to verify migrations, email delivery, auth, and Storage end to end.
