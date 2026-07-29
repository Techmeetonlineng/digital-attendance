const express = require("express");
const pool = require("../config/db");
const qrService = require("../services/qrService");
const { requireAuth, requireRole } = require("../middleware/auth");
const { parsePagination, paginationMeta } = require("../utils/pagination");

const router = express.Router();

const SESSION_DEFAULT_DURATION_MINUTES = parseInt(
  process.env.SESSION_DEFAULT_DURATION_MINUTES || "120",
  10
);

// Instructor creates a class session (bound to a location + radius)
router.post("/", requireAuth, requireRole("instructor", "admin"), async (req, res) => {
  const { courseId, geoLat, geoLng, geoRadiusM, endsAt } = req.body;
  if (!courseId || geoLat == null || geoLng == null) {
    return res.status(400).json({ error: "missing_fields" });
  }

  // If the instructor doesn't set an explicit end time, default to a
  // bounded window rather than leaving the session open indefinitely —
  // an unbounded session means QR codes (and check-ins) stay issuable
  // forever, which defeats the point of a session-scoped code.
  const resolvedEndsAt =
    endsAt || new Date(Date.now() + SESSION_DEFAULT_DURATION_MINUTES * 60 * 1000);

  const { rows } = await pool.query(
    `INSERT INTO sessions (course_id, instructor_id, geo_lat, geo_lng, geo_radius_m, ends_at)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING *`,
    [
      courseId,
      req.user.sub,
      geoLat,
      geoLng,
      geoRadiusM || process.env.DEFAULT_GEO_RADIUS_METERS || 60,
      resolvedEndsAt,
    ]
  );
  res.status(201).json({ session: rows[0] });
});

// Fetch a single session's own details (geo, radius, ends_at). Added
// because none of the other session routes return this on their own —
// a client that only has a session id (e.g. after a page reload) had
// no way to look it back up.
router.get("/:id", requireAuth, requireRole("instructor", "admin"), async (req, res) => {
  const { id } = req.params;

  const { rows } = await pool.query(`SELECT * FROM sessions WHERE id = $1`, [id]);
  const session = rows[0];
  if (!session) return res.status(404).json({ error: "session_not_found" });
  if (session.instructor_id !== req.user.sub && req.user.role !== "admin") {
    return res.status(403).json({ error: "forbidden" });
  }

  res.json({ session });
});

// Instructor requests a fresh QR token for an active session.
// The dashboard should call this on a timer (every ttlSeconds) to keep
// the displayed code rotating.
router.post("/:id/qr", requireAuth, requireRole("instructor", "admin"), async (req, res) => {
  const { id } = req.params;

  const { rows } = await pool.query(`SELECT * FROM sessions WHERE id = $1`, [id]);
  const session = rows[0];
  if (!session) return res.status(404).json({ error: "session_not_found" });
  if (session.instructor_id !== req.user.sub && req.user.role !== "admin") {
    return res.status(403).json({ error: "forbidden" });
  }
  if (session.ends_at && new Date(session.ends_at) < new Date()) {
    return res.status(410).json({ error: "session_ended" });
  }

  const qr = await qrService.issueToken(id);
  res.json({
    qrImageDataUrl: qr.qrImageDataUrl,
    expiresAt: qr.expiresAt,
    ttlSeconds: qr.ttlSeconds,
  });
});

// Instructor ends a session immediately, rather than waiting for the
// default/scheduled ends_at to pass. Same effect as natural expiry:
// no further QR tokens can be issued for it.
router.patch("/:id/end", requireAuth, requireRole("instructor", "admin"), async (req, res) => {
  const { id } = req.params;

  const { rows } = await pool.query(`SELECT * FROM sessions WHERE id = $1`, [id]);
  const session = rows[0];
  if (!session) return res.status(404).json({ error: "session_not_found" });
  if (session.instructor_id !== req.user.sub && req.user.role !== "admin") {
    return res.status(403).json({ error: "forbidden" });
  }

  const updated = await pool.query(
    `UPDATE sessions SET ends_at = LEAST(COALESCE(ends_at, now()), now()) WHERE id = $1 RETURNING *`,
    [id]
  );
  res.json({ session: updated.rows[0] });
});

// Instructor's live roster for a session
router.get("/:id/attendance", requireAuth, requireRole("instructor", "admin"), async (req, res) => {
  const { id } = req.params;

  // This check was present on the sibling /:id/qr and /:id/end routes
  // but missing here — meaning any instructor account could previously
  // view any other instructor's full roster (student names and emails)
  // just by knowing or guessing a session UUID. Found and fixed during
  // a consolidation pass; see README for the full writeup.
  const sessionResult = await pool.query(`SELECT instructor_id FROM sessions WHERE id = $1`, [id]);
  if (sessionResult.rows.length === 0) return res.status(404).json({ error: "session_not_found" });
  if (sessionResult.rows[0].instructor_id !== req.user.sub && req.user.role !== "admin") {
    return res.status(403).json({ error: "forbidden" });
  }

  const { limit, offset } = parsePagination(req.query);
  const { rows } = await pool.query(
    `SELECT ar.id, ar.status, ar.reject_reason, ar.scanned_at, ar.sync_source,
            u.name AS student_name, u.email AS student_email,
            COUNT(*) OVER() AS total_count
     FROM attendance_records ar
     JOIN users u ON u.id = ar.student_id
     WHERE ar.session_id = $1
     ORDER BY ar.scanned_at ASC
     LIMIT $2 OFFSET $3`,
    [id, limit, offset]
  );
  const total = rows.length > 0 ? parseInt(rows[0].total_count, 10) : 0;
  res.json({
    attendance: rows.map(({ total_count, ...rest }) => rest),
    pagination: paginationMeta({ limit, offset, total }),
  });
});

module.exports = router;