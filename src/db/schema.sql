-- Agile QR-Code Attendance System — core schema
-- Run via: npm run migrate

CREATE EXTENSION IF NOT EXISTS "pgcrypto"; -- for gen_random_uuid()

CREATE TABLE IF NOT EXISTS users (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name          TEXT NOT NULL,
  email         TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL CHECK (role IN ('admin', 'instructor', 'student')),
  is_active     BOOLEAN NOT NULL DEFAULT true,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Safe to re-run against an existing database that predates this column
-- (schema.sql runs on every container start — see docker-compose.yml).
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT true;

CREATE TABLE IF NOT EXISTS courses (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name          TEXT NOT NULL,
  instructor_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS enrollments (
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  course_id   UUID NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  enrolled_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, course_id)
);

CREATE TABLE IF NOT EXISTS sessions (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id      UUID NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  instructor_id  UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  starts_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  ends_at        TIMESTAMPTZ,
  geo_lat        DOUBLE PRECISION NOT NULL,
  geo_lng        DOUBLE PRECISION NOT NULL,
  geo_radius_m   INTEGER NOT NULL DEFAULT 60,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Audit log of issued QR tokens. The live/authoritative copy for expiry
-- checks lives in Redis (key: qr:<token>, TTL-based); this table is the
-- durable record used for replay detection and reporting.
CREATE TABLE IF NOT EXISTS qr_tokens (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id  UUID NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  token       TEXT NOT NULL UNIQUE,
  issued_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at  TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS devices (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id           UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  fingerprint_hash  TEXT NOT NULL,
  first_seen_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, fingerprint_hash)
);

CREATE TABLE IF NOT EXISTS attendance_records (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id   UUID NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  student_id   UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device_id    UUID REFERENCES devices(id) ON DELETE SET NULL,
  scanned_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  captured_at  TIMESTAMPTZ NOT NULL DEFAULT now(), -- when the client actually captured the scan (may predate scanned_at if offline)
  geo_lat      DOUBLE PRECISION,
  geo_lng      DOUBLE PRECISION,
  geo_accuracy_m INTEGER,
  status       TEXT NOT NULL CHECK (status IN ('present', 'flagged', 'rejected')),
  reject_reason TEXT,
  sync_source  TEXT NOT NULL DEFAULT 'online' CHECK (sync_source IN ('online', 'offline_sync')),
  UNIQUE (session_id, student_id)
);

CREATE TABLE IF NOT EXISTS offline_queue (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id   UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  session_id   UUID NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  payload      JSONB NOT NULL,
  captured_at  TIMESTAMPTZ NOT NULL,
  synced_at    TIMESTAMPTZ
);

-- Records every admin action that changes another account's access —
-- role changes, deactivation, reactivation, deletion. Deliberately does
-- NOT reference users(id) with a foreign key: an audit record for a
-- deleted user needs to survive the deletion itself (that's the whole
-- point — "who deleted this account and when" has to remain answerable
-- after the account is gone), so actor_id/target_id are plain UUIDs
-- with the email/name captured as text at the time of the action.
CREATE TABLE IF NOT EXISTS admin_audit_log (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id        UUID NOT NULL,
  actor_email     TEXT NOT NULL,
  action          TEXT NOT NULL,
  target_id       UUID NOT NULL,
  target_email    TEXT,
  details         JSONB,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_sessions_course ON sessions(course_id);
CREATE INDEX IF NOT EXISTS idx_attendance_session ON attendance_records(session_id);
CREATE INDEX IF NOT EXISTS idx_attendance_student ON attendance_records(student_id);
CREATE INDEX IF NOT EXISTS idx_qr_tokens_session ON qr_tokens(session_id);
CREATE INDEX IF NOT EXISTS idx_offline_queue_unsynced ON offline_queue(student_id) WHERE synced_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_audit_log_target ON admin_audit_log(target_id);
CREATE INDEX IF NOT EXISTS idx_audit_log_created ON admin_audit_log(created_at DESC);
