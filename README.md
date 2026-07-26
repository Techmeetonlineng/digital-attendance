# QR-Code Attendance System — API

Node.js/Express + PostgreSQL + Redis backend implementing the check-in
validation flow from the system design: dynamic QR tokens, geolocation
radius checks, device fingerprint reuse detection, and offline sync.

## Quick start (Docker)

This is the fastest way to actually run the whole thing, including
Postgres and Redis — no local install of either required.

```bash
docker compose up --build
```

That builds the app image, starts Postgres and Redis, waits for both to
report healthy, runs the schema migration, and starts the API on
`http://localhost:3000`. The migration re-runs on every `up` but is
idempotent (every `CREATE TABLE`/`CREATE INDEX` is `IF NOT EXISTS`), so
this is safe to leave in the startup command rather than a separate step.

To stop everything: `docker compose down` (add `-v` to also wipe the
Postgres volume and start clean next time).

**Note on the bundled config**: `docker-compose.yml` sets a placeholder
`JWT_SECRET` directly in the file for convenience. That's fine for local
testing; replace it before this touches anything real (see the manual
setup below for using a proper `.env`).

## Manual setup (without Docker)

1. **Install dependencies**
   ```bash
   npm install
   ```

2. **Start PostgreSQL and Redis** (locally or via Docker), then create the database:
   ```bash
   createdb attendance_db
   ```

3. **Configure environment**
   ```bash
   cp .env.example .env
   # edit .env with your DATABASE_URL, REDIS_URL, and a real JWT_SECRET
   ```

4. **Run the schema migration**
   ```bash
   npm run migrate
   ```

5. **Start the server**
   ```bash
   npm start
   # or, for auto-restart on changes:
   npm run dev
   ```

The API is now listening on `http://localhost:3000` (or your configured `PORT`).

## Endpoints implemented so far

| Method | Path | Role | Purpose |
|---|---|---|---|
| POST | `/auth/register` | — | Create a user |
| POST | `/auth/login` | — | Get a JWT |
| POST | `/courses` | instructor/admin | Create a course |
| GET | `/courses` | instructor/admin | List your courses |
| GET | `/courses/:id/enrollments` | instructor/admin | List enrolled students |
| POST | `/courses/:id/enrollments` | instructor/admin | Enroll a student by email |
| POST | `/courses/:id/enrollments/bulk` | instructor/admin | Enroll up to 500 students at once |
| DELETE | `/courses/:id/enrollments/:studentId` | instructor/admin | Remove a student |
| POST | `/sessions` | instructor/admin | Create a class session with location + radius |
| POST | `/sessions/:id/qr` | instructor/admin | Issue a fresh rotating QR token (call on a timer) |
| PATCH | `/sessions/:id/end` | instructor/admin | End a session immediately (before its scheduled `ends_at`) |
| GET | `/sessions/:id/attendance` | instructor/admin | Live roster for a session |
| GET | `/courses/:id/reports` | instructor/admin | Per-session and per-student attendance analytics |
| POST | `/attendance/checkin` | student | Submit a live scan |
| POST | `/attendance/sync` | student | Bulk-submit offline-queued scans |

`/auth/login` and `/auth/register` are rate-limited via Redis:
login is limited both per-IP (8 attempts / 15 min) and per-account
(20 attempts / 15 min across all IPs, catching distributed brute-force
attempts against one email); register is limited per-IP (10 / hour).
If Redis is unreachable the limiter fails open rather than blocking
auth entirely.

## Frontend

Plain HTML/CSS/JS, served statically by Express from `/public` — no build
step required.

- `/index.html` — sign in
- `/register.html` — create an account (student or instructor)
- `/dashboard.html` — instructor: create a course, manage the roster
  (one at a time or bulk-paste a list/CSV), start a session at your
  current location, and display the rotating QR with a live roster
- `/scan.html` — student: camera-based QR scan, captures geolocation +
  device fingerprint, submits the check-in, and queues attempts locally
  if the network request fails, auto-syncing on reconnect
- `/reports.html` — instructor: per-session and per-student attendance
  analytics, with CSV export of either table

Design notes: a single amber accent marks anything time-bound (the QR
countdown ring, sync-pending states); IBM Plex Mono is used specifically
for data (codes, timestamps, statuses) to visually separate "system state"
from interface labels. The bracket "viewfinder" frame around the QR/camera
is the one recurring visual motif tying the instructor and student views
together.

## Testing note

This project was built and syntax-checked in a network-isolated sandbox,
so dependencies could not be installed there and the full request/response
cycle (JWT signing, Redis TTL behavior, Postgres queries) has **not** been
exercised end-to-end yet. `docker compose up --build` (above) is the
lowest-friction way to close that gap — it needs nothing installed
locally except Docker itself. Once it's running:
1. Register an instructor and a student (via `/register.html`)
2. As the instructor: create a course, enroll the student, start a
   session, watch the QR rotate
3. As the student, on a second device/browser: scan the QR, confirm
   the check-in lands in the live roster
4. Check `/reports.html` reflects it, and try `npm test` for the unit
   suite (`docker compose exec app npm test`, or locally with
   `npm install && npm test`)

## Design notes reflected in this code

- **QR rotation**: the dashboard should call `POST /sessions/:id/qr` every
  `ttlSeconds` (from the response) to keep swapping the displayed code —
  this is what defeats screenshot sharing.
- **Token liveness** is enforced by a Redis key with native TTL, not by
  comparing timestamps in Postgres — no polling required.
- **Low-accuracy geolocation** doesn't hard-fail; it's flagged
  (`status: 'flagged'`, `reason: 'low_geolocation_accuracy'`) for
  instructor review, per the open item on indoor GPS accuracy.
- **Offline sync never blindly trusts a queued record.** Each item runs
  through the same four checks as a live check-in, and a failure becomes
  `flagged` (for review) rather than a silent accept or reject.
- **Enrollment is enforced server-side** at check-in time — a valid QR
  scan from a student who isn't on the course roster is rejected
  (`not_enrolled`), independent of the four validation checks.
- **Sessions have a bounded lifetime.** If an instructor doesn't set an
  explicit `endsAt`, one is defaulted (`SESSION_DEFAULT_DURATION_MINUTES`,
  120 by default). Once a session's `ends_at` has passed, `POST
  /sessions/:id/qr` returns `410 session_ended` — no new QR tokens can be
  minted for it. Check-in itself doesn't need a separate expiry check:
  since a valid token can't exist for an ended session, this is enforced
  entirely at the point of issuance.
- **Instructors can end a session early** via `PATCH /sessions/:id/end`,
  rather than being stuck with the default/scheduled window even after
  class is clearly over. Implemented as `ends_at = LEAST(ends_at, now())`
  so it's idempotent and can't accidentally *extend* a session that
  already ended.

## Security hardening in this pass

- **helmet** is applied with a CSP scoped to what this app actually
  loads (self + Google Fonts + the jsQR CDN script) rather than either
  helmet's strict same-origin default (which would silently break the
  frontend) or disabling CSP entirely.
- **CORS** defaults permissive for local dev but honors `ALLOWED_ORIGIN`
  if set — restrict this before deploying anywhere real.
- **Registration validates input**: proper email format, an 8-character
  password minimum, and — this was a real gap — **`role` is now
  restricted to `student`/`instructor`**. Previously nothing stopped
  someone from POSTing `role: "admin"` to `/auth/register` and granting
  themselves full admin access. Admin accounts now have to be created
  some other way (direct DB insert, or a future invite-only endpoint).
- **`/health`** now actually pings Postgres and Redis instead of just
  confirming the Node process is alive — this is what a load balancer or
  the Docker healthcheck should point at for a meaningful signal.

## Tests

```bash
npm install
npm test
```

Covers, as unit tests with the DB/Redis layers mocked:

- `tests/geo.test.js` — the haversine distance math and the radius/accuracy
  leniency logic (pure functions, no mocking needed)
- `tests/qrService.test.js` — token issuance, signature/expiry verification,
  and single-use consumption
- `tests/validationService.test.js` — all four check-in checks individually,
  plus the happy path
- `tests/rateLimit.test.js` — window counting, blocking, fail-open behavior
- `tests/extractEmails.test.js` — the bulk-enrollment paste parser (plain
  lists, pasted CSVs, dedup/case-folding)
- `tests/validators.test.js` — email/password validation, and the
  admin-self-registration regression guard

**Not covered yet**: route-level integration tests (would need a real or
in-memory Postgres + Redis), and most of the frontend JS beyond the
extraction logic above.

## Not yet built (next steps)

- Automated route-level integration tests
