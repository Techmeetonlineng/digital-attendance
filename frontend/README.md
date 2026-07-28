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

Every page under `src/pages/student`, `src/pages/instructor`, and
`src/pages/admin` is a stub. The scan flow, live QR display, rosters,
reports, and admin user management are the next phases.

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
