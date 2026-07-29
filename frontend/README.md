# QR Attendance — Frontend (Phase 1: Auth + Routing Shell)

React + Vite SPA for the `qr-attendance-system` backend.

## What's here

- Login / register, talking to `POST /auth/login` and `POST /auth/register`.
  Registration only offers **student** and **instructor** — the backend
  rejects a self-registered `admin` role by design (see `validators.js`).
- A JWT-based `AuthContext` — the token and decoded user are cached in
  `localStorage` so a refresh doesn't bounce you back to `/login`.
- `ProtectedRoute` — gates a route behind login, and optionally behind a
  specific set of roles (an instructor hitting `/admin` gets redirected
  to `/instructor`, not shown a blank 403).
- A role-aware sidebar shell (`Layout.jsx`) with placeholder pages for
  each role's sections, so every route in the nav already resolves to
  something instead of a 404.

## What's *not* here yet

Everything planned for this phase is wired up: auth, student
scan/history, instructor courses/sessions/reports, admin
users/courses/audit-log, and a shared settings page for password
changes — all against the real backend endpoints, not mocked data.

## Backend fixes included

This build assumes the two backend fixes from `backend-fixes/` are
applied (`GET /courses` now works for admins; `GET /sessions/:id` and
`GET /courses/:id/sessions` now exist). The instructor Sessions page
uses `GET /sessions/:id` to refresh session details after a reload,
falling back to a `localStorage` cache only if that call fails
(offline, etc.) — not because the endpoint is missing anymore.

## Known backend gap: no way to re-fetch a session

*(resolved — see above)*

## Testing multiple accounts at once

Login state lives in `sessionStorage`, not `localStorage` — scoped per
browser tab. Open a student in one tab, an instructor in another, and
an admin in a third, and each stays logged in independently. Closing a
tab ends that tab's session (same as the JWT just expiring); it
doesn't log out your other tabs.

## Setup

```bash
cd frontend
npm install
cp .env.example .env   # point VITE_API_URL at your running backend
npm run dev
```

Make sure the backend (`qr-attendance-system`) is running first —
by default this expects it at `http://localhost:3000`.

## Note on the backend's `/courses` endpoint

The instructor `Courses` page will call `GET /courses`, which currently
filters by `instructor_id = req.user.sub`. For an **admin** user this
returns an empty list even though admins can create courses for other
instructors. Worth fixing on the backend (or having the frontend switch
to `GET /admin/courses` when `user.role === "admin"`) before that page
is built out.
