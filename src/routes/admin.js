const express = require("express");
const pool = require("../config/db");
const {
  requireAuth,
  requireRole,
  REVOKED_KEY_PREFIX,
} = require("../middleware/auth");
const { parsePagination, paginationMeta } = require("../utils/pagination");
const { getRedis } = require("../config/redis");
const { recordAdminAction } = require("../utils/auditLog");

const router = express.Router();

// Every route here is admin-only.
router.use(requireAuth, requireRole("admin"));

// List every user in the system, optionally filtered by role.
router.get("/users", async (req, res) => {
  const { limit, offset } = parsePagination(req.query);
  const { role } = req.query;

  const validRoles = ["admin", "instructor", "student"];
  if (role && !validRoles.includes(role)) {
    return res.status(400).json({ error: "invalid_role_filter" });
  }

  const conditions = role ? "WHERE role = $3" : "";
  const params = role ? [limit, offset, role] : [limit, offset];

  const { rows } = await pool.query(
    `SELECT id, name, email, role, is_active, created_at, COUNT(*) OVER() AS total_count
     FROM users
     ${conditions}
     ORDER BY created_at DESC
     LIMIT $1 OFFSET $2`,
    params,
  );
  const total = rows.length > 0 ? parseInt(rows[0].total_count, 10) : 0;
  res.json({
    users: rows.map(({ total_count, ...rest }) => rest),
    pagination: paginationMeta({ limit, offset, total }),
  });
});

// Promote or demote a user's role. This is the only way to create an
// additional admin account, since self-registration deliberately
// excludes the admin role (see validators.js) — but that also means
// the *first* admin can't come from here (nothing is an admin yet to
// call it). Bootstrap the first one directly in the database; see the
// README for the exact command.
router.patch("/users/:id/role", async (req, res) => {
  const { id } = req.params;
  const { role } = req.body;
  const validRoles = ["admin", "instructor", "student"];
  if (!validRoles.includes(role)) {
    return res.status(400).json({ error: "invalid_role" });
  }

  // Prevent an admin from locking themselves out by demoting their own
  // only-admin account. Simple guard: never allow self-modification
  // through this endpoint — role changes to your own account need a
  // second admin (or direct DB access), same as the bootstrap case.
  if (id === req.user.sub) {
    return res.status(422).json({ error: "cannot_modify_own_role" });
  }

  const { rows } = await pool.query(
    `UPDATE users SET role = $1 WHERE id = $2 RETURNING id, name, email, role`,
    [role, id],
  );
  if (rows.length === 0)
    return res.status(404).json({ error: "user_not_found" });

  await recordAdminAction({
    actor: req.user,
    action: "user.role_changed",
    target: rows[0],
    details: { newRole: role },
  });

  res.json({ user: rows[0] });
});

// Deactivates a user without deleting them — login is blocked, but
// their attendance history, enrollments, and course/session records
// stay intact. This is the recommended way to "remove" someone from
// an attendance system, where historical records typically need to be
// retained (compliance, grade disputes, etc.) even after the person
// leaves. Prefer this over DELETE below unless you specifically need
// the data gone.
router.patch("/users/:id/deactivate", async (req, res) => {
  const { id } = req.params;
  if (id === req.user.sub) {
    return res.status(422).json({ error: "cannot_deactivate_own_account" });
  }

  const { rows } = await pool.query(
    `UPDATE users SET is_active = false WHERE id = $1 RETURNING id, name, email, role, is_active`,
    [id],
  );
  if (rows.length === 0)
    return res.status(404).json({ error: "user_not_found" });

  // This is what makes deactivation immediate rather than "eventually,
  // once their current token expires" — see requireAuth for the other
  // half of this mechanism.
  try {
    const redis = await getRedis();
    await redis.set(`${REVOKED_KEY_PREFIX}${id}`, "1");
  } catch (err) {
    console.error(
      "Failed to set revocation flag (DB update still succeeded):",
      err.message,
    );
  }

  await recordAdminAction({
    actor: req.user,
    action: "user.deactivated",
    target: rows[0],
  });

  res.json({ user: rows[0] });
});

router.patch("/users/:id/reactivate", async (req, res) => {
  const { id } = req.params;
  const { rows } = await pool.query(
    `UPDATE users SET is_active = true WHERE id = $1 RETURNING id, name, email, role, is_active`,
    [id],
  );
  if (rows.length === 0)
    return res.status(404).json({ error: "user_not_found" });

  try {
    const redis = await getRedis();
    await redis.del(`${REVOKED_KEY_PREFIX}${id}`);
  } catch (err) {
    console.error("Failed to clear revocation flag:", err.message);
  }

  await recordAdminAction({
    actor: req.user,
    action: "user.reactivated",
    target: rows[0],
  });

  res.json({ user: rows[0] });
});

// Remove a user entirely. Cascades through enrollments, attendance
// records, and devices per the ON DELETE CASCADE foreign keys in the
// schema — but courses.instructor_id and sessions.instructor_id are
// ON DELETE RESTRICT, not CASCADE, specifically so deleting an
// instructor can't silently wipe out their entire course catalog.
// That means deleting an instructor who still owns courses fails with
// a clear error rather than either hanging (see express-async-errors
// note in server.js) or unintentionally destroying course data.
router.delete("/users/:id", async (req, res) => {
  const { id } = req.params;
  if (id === req.user.sub) {
    return res.status(422).json({ error: "cannot_delete_own_account" });
  }

  try {
    const { rows } = await pool.query(
      `DELETE FROM users WHERE id = $1 RETURNING id, name, email, role`,
      [id],
    );
    if (rows.length === 0)
      return res.status(404).json({ error: "user_not_found" });

    // Same mechanism as deactivate — without this, a deleted user's
    // still-valid JWT would keep working in full (including admin
    // actions, for a deleted admin) until it naturally expired, despite
    // the underlying account being gone entirely. This was documented
    // as already working in an earlier round's OpenAPI update but had
    // not actually been implemented here — caught and fixed together.
    try {
      const redis = await getRedis();
      await redis.set(`${REVOKED_KEY_PREFIX}${id}`, "1");
    } catch (err) {
      console.error("Failed to set revocation flag on delete:", err.message);
    }

    await recordAdminAction({
      actor: req.user,
      action: "user.deleted",
      target: rows[0],
    });

    res.status(204).send();
  } catch (err) {
    if (err.code === "23503") {
      return res.status(409).json({
        error: "instructor_has_courses",
        hint: "Reassign or delete their courses first, or use /deactivate instead.",
      });
    }
    throw err; // anything else falls through to the global error handler
  }
});

// System-wide course list (not scoped to one instructor) — for admin
// oversight of everything running on the platform.
router.get("/courses", async (req, res) => {
  const { limit, offset } = parsePagination(req.query);
  const { rows } = await pool.query(
    `SELECT c.id, c.name, c.created_at,
            u.name AS instructor_name, u.email AS instructor_email,
            COUNT(*) OVER() AS total_count
     FROM courses c
     JOIN users u ON u.id = c.instructor_id
     ORDER BY c.created_at DESC
     LIMIT $1 OFFSET $2`,
    [limit, offset],
  );
  const total = rows.length > 0 ? parseInt(rows[0].total_count, 10) : 0;
  res.json({
    courses: rows.map(({ total_count, ...rest }) => rest),
    pagination: paginationMeta({ limit, offset, total }),
  });
});

// The audit trail itself — who did what to whom, and when. Not scoped
// to a single target; filterable by target user if needed.
router.get("/audit-log", async (req, res) => {
  const { limit, offset } = parsePagination(req.query);
  const { targetId } = req.query;

  const conditions = targetId ? "WHERE target_id = $3" : "";
  const params = targetId ? [limit, offset, targetId] : [limit, offset];

  const { rows } = await pool.query(
    `SELECT id, actor_id, actor_email, action, target_id, target_email, details, created_at,
            COUNT(*) OVER() AS total_count
     FROM admin_audit_log
     ${conditions}
     ORDER BY created_at DESC
     LIMIT $1 OFFSET $2`,
    params,
  );
  const total = rows.length > 0 ? parseInt(rows[0].total_count, 10) : 0;
  res.json({
    entries: rows.map(({ total_count, ...rest }) => rest),
    pagination: paginationMeta({ limit, offset, total }),
  });
});

// ==========================================
// Admin Dashboard Statistics
// ==========================================

router.get("/dashboard", async (req, res) => {
  try {
    const students = await pool.query(
      "SELECT COUNT(*)::int AS total FROM users WHERE role='student'",
    );

    const instructors = await pool.query(
      "SELECT COUNT(*)::int AS total FROM users WHERE role='instructor'",
    );

    const courses = await pool.query(
      "SELECT COUNT(*)::int AS total FROM courses",
    );

    const sessions = await pool.query(`
      SELECT COUNT(*)::int AS total
      FROM sessions
      WHERE ends_at IS NULL OR ends_at > NOW()
    `);

    res.json({
      students: students.rows[0].total,
      instructors: instructors.rows[0].total,
      courses: courses.rows[0].total,
      activeSessions: sessions.rows[0].total,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({
      error: "dashboard_error",
    });
  }
});

module.exports = router;
