const express = require("express");
const pool = require("../config/db");
const { requireAuth, requireRole } = require("../middleware/auth");
const { validateCheckin } = require("../services/validationService");
const { parsePagination, paginationMeta } = require("../utils/pagination");

const router = express.Router();

async function isEnrolled(studentId, courseId) {
  const { rows } = await pool.query(
    `SELECT 1 FROM enrollments WHERE user_id = $1 AND course_id = $2`,
    [studentId, courseId]
  );
  return rows.length > 0;
}

async function getOrCreateDevice(userId, fingerprintHash) {
  const { rows } = await pool.query(
    `INSERT INTO devices (user_id, fingerprint_hash)
     VALUES ($1, $2)
     ON CONFLICT (user_id, fingerprint_hash)
     DO UPDATE SET last_seen_at = now()
     RETURNING id`,
    [userId, fingerprintHash]
  );
  return rows[0].id;
}

async function recordAttendance({ session, studentId, geo, fingerprint, capturedAt, syncSource, result }) {
  const deviceId = fingerprint ? await getOrCreateDevice(studentId, fingerprint) : null;

  const { rows } = await pool.query(
    `INSERT INTO attendance_records
       (session_id, student_id, device_id, captured_at, geo_lat, geo_lng, geo_accuracy_m,
        status, reject_reason, sync_source)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     ON CONFLICT (session_id, student_id) DO NOTHING
     RETURNING *`,
    [
      session.id,
      studentId,
      deviceId,
      capturedAt,
      geo?.lat ?? null,
      geo?.lng ?? null,
      geo?.accuracy ?? null,
      result.status,
      result.reason ?? null,
      syncSource,
    ]
  );
  return rows[0]; // undefined if a record already existed (duplicate check-in)
}

// Live, online check-in
router.post("/checkin", requireAuth, requireRole("student"), async (req, res) => {
  const { token, sessionId, geo, fingerprint } = req.body;
  if (!token || !sessionId || !fingerprint) {
    return res.status(400).json({ error: "missing_fields" });
  }

  const { rows } = await pool.query(`SELECT * FROM sessions WHERE id = $1`, [sessionId]);
  const session = rows[0];
  if (!session) return res.status(404).json({ error: "session_not_found" });

  if (!(await isEnrolled(req.user.sub, session.course_id))) {
    return res.status(403).json({ error: "not_enrolled" });
  }

  const result = await validateCheckin({
    token,
    studentId: req.user.sub,
    geo,
    fingerprint,
    session,
  });

  if (result.status === "rejected") {
    return res.status(422).json({ error: result.reason, distanceM: result.distanceM });
  }

  const record = await recordAttendance({
    session,
    studentId: req.user.sub,
    geo,
    fingerprint,
    capturedAt: new Date(),
    syncSource: "online",
    result,
  });

  if (!record) {
    return res.status(409).json({ error: "already_checked_in" });
  }

  res.status(201).json({ attendance: record });
});

// Bulk sync of offline-queued check-ins, submitted once the device
// reconnects. Each item is re-validated independently — a stale token
// (expired before the device came back online) is flagged, not accepted.
router.post("/sync", requireAuth, requireRole("student"), async (req, res) => {
  const { items } = req.body; // [{ token, sessionId, geo, fingerprint, capturedAt }]
  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: "missing_items" });
  }

  const results = [];
  for (const item of items) {
    const { rows } = await pool.query(`SELECT * FROM sessions WHERE id = $1`, [item.sessionId]);
    const session = rows[0];
    if (!session) {
      results.push({ sessionId: item.sessionId, status: "rejected", reason: "session_not_found" });
      continue;
    }

    if (!(await isEnrolled(req.user.sub, session.course_id))) {
      results.push({ sessionId: item.sessionId, status: "rejected", reason: "not_enrolled" });
      continue;
    }

    const result = await validateCheckin({
      token: item.token,
      studentId: req.user.sub,
      geo: item.geo,
      fingerprint: item.fingerprint,
      session,
    });

    // Offline-captured items that fail validation are flagged for
    // instructor review rather than silently dropped.
    const finalResult =
      result.status === "rejected"
        ? { status: "flagged", reason: `offline_sync_failed_${result.reason}` }
        : result;

    const record = await recordAttendance({
      session,
      studentId: req.user.sub,
      geo: item.geo,
      fingerprint: item.fingerprint,
      capturedAt: item.capturedAt ? new Date(item.capturedAt) : new Date(),
      syncSource: "offline_sync",
      result: finalResult,
    });

    results.push({
      sessionId: item.sessionId,
      status: record ? finalResult.status : "duplicate",
    });
  }

  res.json({ results });
});

// Student's own check-in history across every course they're enrolled in.
router.get("/mine", requireAuth, requireRole("student"), async (req, res) => {
  const { limit, offset } = parsePagination(req.query);
  const { rows } = await pool.query(
    `SELECT ar.id, ar.status, ar.scanned_at, ar.sync_source,
            c.name AS course_name, s.starts_at AS session_starts_at,
            COUNT(*) OVER() AS total_count
     FROM attendance_records ar
     JOIN sessions s ON s.id = ar.session_id
     JOIN courses c ON c.id = s.course_id
     WHERE ar.student_id = $1
     ORDER BY ar.scanned_at DESC
     LIMIT $2 OFFSET $3`,
    [req.user.sub, limit, offset]
  );
  const total = rows.length > 0 ? parseInt(rows[0].total_count, 10) : 0;
  res.json({
    attendance: rows.map(({ total_count, ...rest }) => rest),
    pagination: paginationMeta({ limit, offset, total }),
  });
});

module.exports = router;
