const express = require("express");
const pool = require("../config/db");
const { requireAuth, requireRole } = require("../middleware/auth");
const { parsePagination, paginationMeta } = require("../utils/pagination");

const router = express.Router();

// Instructor creates a course
// Create Course
router.post(
  "/",
  requireAuth,
  requireRole("admin", "instructor"),
  async (req, res) => {
    const { name, instructorId } = req.body;

    if (!name || !name.trim()) {
      return res.status(400).json({
        error: "course_name_required",
      });
    }

    let assignedInstructor = req.user.sub;

    // Admin can choose an instructor
    if (req.user.role === "admin") {
      if (!instructorId) {
        return res.status(400).json({
          error: "instructor_required",
        });
      }

      const instructor = await pool.query(
        `
        SELECT id
        FROM users
        WHERE id=$1
        AND role='instructor'
        `,
        [instructorId],
      );

      if (instructor.rows.length === 0) {
        return res.status(404).json({
          error: "instructor_not_found",
        });
      }

      assignedInstructor = instructorId;
    }

    const { rows } = await pool.query(
      `
      INSERT INTO courses(name,instructor_id)
      VALUES($1,$2)
      RETURNING *
      `,
      [name.trim(), assignedInstructor],
    );

    res.status(201).json({
      course: rows[0],
    });
  },
);

// Instructor lists their own courses. An admin isn't the instructor_id
// on any course themselves, so filtering by req.user.sub for them
// would always return an empty list — admins get every course instead.
router.get(
  "/",
  requireAuth,
  requireRole("instructor", "admin"),
  async (req, res) => {
    const query =
      req.user.role === "admin"
        ? { text: `SELECT * FROM courses ORDER BY created_at DESC`, values: [] }
        : {
            text: `SELECT * FROM courses WHERE instructor_id = $1 ORDER BY created_at DESC`,
            values: [req.user.sub],
          };
    const { rows } = await pool.query(query.text, query.values);
    res.json({ courses: rows });
  },
);

async function loadOwnedCourse(req, res) {
  const { id } = req.params;
  const { rows } = await pool.query(`SELECT * FROM courses WHERE id = $1`, [
    id,
  ]);
  if (rows.length === 0) {
    res.status(404).json({ error: "course_not_found" });
    return null;
  }
  if (rows[0].instructor_id !== req.user.sub && req.user.role !== "admin") {
    res.status(403).json({ error: "forbidden" });
    return null;
  }
  return rows[0];
}

// Rename a course
router.patch(
  "/:id",
  requireAuth,
  requireRole("instructor", "admin"),
  async (req, res) => {
    const course = await loadOwnedCourse(req, res);
    if (!course) return; // response already sent by loadOwnedCourse

    const { name } = req.body;
    if (!name || !name.trim())
      return res.status(400).json({ error: "missing_fields" });

    const { rows } = await pool.query(
      `UPDATE courses SET name = $1 WHERE id = $2 RETURNING *`,
      [name.trim(), course.id],
    );
    res.json({ course: rows[0] });
  },
);

// Delete a course — cascades to its sessions, enrollments, and every
// attendance record tied to those sessions (ON DELETE CASCADE in the
// schema). There's no undo; the frontend should confirm before calling
// this.
router.delete(
  "/:id",
  requireAuth,
  requireRole("instructor", "admin"),
  async (req, res) => {
    const course = await loadOwnedCourse(req, res);
    if (!course) return;

    await pool.query(`DELETE FROM courses WHERE id = $1`, [course.id]);
    res.status(204).send();
  },
);

// Attendance analytics for a course: per-session rollups and a
// per-student attendance rate across every session held so far.
router.get(
  "/:id/reports",
  requireAuth,
  requireRole("instructor", "admin"),
  async (req, res) => {
    const { id } = req.params;

    const course = await pool.query(`SELECT * FROM courses WHERE id = $1`, [
      id,
    ]);
    if (course.rows.length === 0)
      return res.status(404).json({ error: "course_not_found" });
    if (
      course.rows[0].instructor_id !== req.user.sub &&
      req.user.role !== "admin"
    ) {
      return res.status(403).json({ error: "forbidden" });
    }

    const enrolledCountResult = await pool.query(
      `SELECT COUNT(*)::int AS count FROM enrollments WHERE course_id = $1`,
      [id],
    );
    const enrolledCount = enrolledCountResult.rows[0].count;

    const sessions = await pool.query(
      `SELECT s.id, s.starts_at, s.ends_at,
            COUNT(ar.id) FILTER (WHERE ar.status = 'present')::int AS present_count,
            COUNT(ar.id) FILTER (WHERE ar.status = 'flagged')::int AS flagged_count
     FROM sessions s
     LEFT JOIN attendance_records ar ON ar.session_id = s.id
     WHERE s.course_id = $1
     GROUP BY s.id
     ORDER BY s.starts_at DESC`,
      [id],
    );

    const totalSessions = sessions.rows.length;

    const students = await pool.query(
      `SELECT u.id, u.name, u.email,
            COUNT(DISTINCT ar.session_id) FILTER (WHERE ar.status IN ('present', 'flagged'))::int AS attended_count
     FROM enrollments e
     JOIN users u ON u.id = e.user_id
     LEFT JOIN attendance_records ar
       ON ar.student_id = u.id
      AND ar.session_id IN (SELECT id FROM sessions WHERE course_id = $1)
     WHERE e.course_id = $1
     GROUP BY u.id, u.name, u.email
     ORDER BY u.name`,
      [id],
    );

    res.json({
      course: course.rows[0],
      enrolledCount,
      totalSessions,
      sessions: sessions.rows.map((s) => ({
        ...s,
        attendanceRate:
          enrolledCount > 0
            ? (s.present_count + s.flagged_count) / enrolledCount
            : null,
      })),
      students: students.rows.map((s) => ({
        ...s,
        attendanceRate:
          totalSessions > 0 ? s.attended_count / totalSessions : null,
      })),
    });
  },
);

// List students enrolled in a course
router.get(
  "/:id/enrollments",
  requireAuth,
  requireRole("instructor", "admin"),
  async (req, res) => {
    const { id } = req.params;
    const course = await pool.query(`SELECT * FROM courses WHERE id = $1`, [
      id,
    ]);
    if (course.rows.length === 0)
      return res.status(404).json({ error: "course_not_found" });
    if (
      course.rows[0].instructor_id !== req.user.sub &&
      req.user.role !== "admin"
    ) {
      return res.status(403).json({ error: "forbidden" });
    }

    const { limit, offset } = parsePagination(req.query);
    const { rows } = await pool.query(
      `SELECT u.id, u.name, u.email, e.enrolled_at, COUNT(*) OVER() AS total_count
     FROM enrollments e
     JOIN users u ON u.id = e.user_id
     WHERE e.course_id = $1
     ORDER BY u.name
     LIMIT $2 OFFSET $3`,
      [id, limit, offset],
    );
    const total = rows.length > 0 ? parseInt(rows[0].total_count, 10) : 0;
    res.json({
      enrollments: rows.map(({ total_count, ...rest }) => rest),
      pagination: paginationMeta({ limit, offset, total }),
    });
  },
);

// List a course's sessions, most recent first. Complements
// GET /sessions/:id — that fetches one session by id, this is how a
// client discovers which ids exist for a course in the first place
// (there was previously no way to do that at all).
router.get(
  "/:id/sessions",
  requireAuth,
  requireRole("instructor", "admin"),
  async (req, res) => {
    const { id } = req.params;
    const course = await pool.query(`SELECT * FROM courses WHERE id = $1`, [
      id,
    ]);
    if (course.rows.length === 0)
      return res.status(404).json({ error: "course_not_found" });
    if (
      course.rows[0].instructor_id !== req.user.sub &&
      req.user.role !== "admin"
    ) {
      return res.status(403).json({ error: "forbidden" });
    }

    const { limit, offset } = parsePagination(req.query);
    const { rows } = await pool.query(
      `SELECT s.*, COUNT(*) OVER() AS total_count
     FROM sessions s
     WHERE s.course_id = $1
     ORDER BY s.starts_at DESC
     LIMIT $2 OFFSET $3`,
      [id, limit, offset],
    );
    const total = rows.length > 0 ? parseInt(rows[0].total_count, 10) : 0;
    res.json({
      sessions: rows.map(({ total_count, ...rest }) => rest),
      pagination: paginationMeta({ limit, offset, total }),
    });
  },
);

// Enroll a student by email (instructor doesn't need the student's UUID)
router.post(
  "/:id/enrollments",
  requireAuth,
  requireRole("instructor", "admin"),
  async (req, res) => {
    const { id } = req.params;
    const { email } = req.body;
    if (!email) return res.status(400).json({ error: "missing_fields" });

    const course = await pool.query(`SELECT * FROM courses WHERE id = $1`, [
      id,
    ]);
    if (course.rows.length === 0)
      return res.status(404).json({ error: "course_not_found" });
    if (
      course.rows[0].instructor_id !== req.user.sub &&
      req.user.role !== "admin"
    ) {
      return res.status(403).json({ error: "forbidden" });
    }

    const student = await pool.query(
      `SELECT id, name, email, role FROM users WHERE email = $1`,
      [email],
    );
    if (student.rows.length === 0)
      return res.status(404).json({ error: "student_not_found" });
    if (student.rows[0].role !== "student")
      return res.status(422).json({ error: "user_is_not_a_student" });

    try {
      await pool.query(
        `INSERT INTO enrollments (user_id, course_id) VALUES ($1, $2)`,
        [student.rows[0].id, id],
      );
    } catch (err) {
      if (err.code === "23505")
        return res.status(409).json({ error: "already_enrolled" });
      throw err;
    }

    res.status(201).json({ enrolled: student.rows[0] });
  },
);

// Remove a student from a course
router.delete(
  "/:id/enrollments/:studentId",
  requireAuth,
  requireRole("instructor", "admin"),
  async (req, res) => {
    const { id, studentId } = req.params;
    const course = await pool.query(`SELECT * FROM courses WHERE id = $1`, [
      id,
    ]);
    if (course.rows.length === 0)
      return res.status(404).json({ error: "course_not_found" });
    if (
      course.rows[0].instructor_id !== req.user.sub &&
      req.user.role !== "admin"
    ) {
      return res.status(403).json({ error: "forbidden" });
    }

    await pool.query(
      `DELETE FROM enrollments WHERE course_id = $1 AND user_id = $2`,
      [id, studentId],
    );
    res.status(204).send();
  },
);

// Bulk-enroll students by email in one request — e.g. pasted from a
// roster export. Each email is processed independently so one bad
// row (typo, non-student account) doesn't block the rest.
router.post(
  "/:id/enrollments/bulk",
  requireAuth,
  requireRole("instructor", "admin"),
  async (req, res) => {
    const { id } = req.params;
    const { emails } = req.body;
    if (!Array.isArray(emails) || emails.length === 0) {
      return res.status(400).json({ error: "missing_emails" });
    }
    if (emails.length > 500) {
      return res.status(413).json({ error: "too_many_emails", max: 500 });
    }

    const course = await pool.query(`SELECT * FROM courses WHERE id = $1`, [
      id,
    ]);
    if (course.rows.length === 0)
      return res.status(404).json({ error: "course_not_found" });
    if (
      course.rows[0].instructor_id !== req.user.sub &&
      req.user.role !== "admin"
    ) {
      return res.status(403).json({ error: "forbidden" });
    }

    const results = [];
    // Dedupe while preserving first-seen order, so a repeated row in the
    // pasted list doesn't show up as a false "already_enrolled" against
    // itself.
    const seen = new Set();
    for (const raw of emails) {
      const email = String(raw || "")
        .trim()
        .toLowerCase();
      if (!email || seen.has(email)) continue;
      seen.add(email);

      const student = await pool.query(
        `SELECT id, name, email, role FROM users WHERE email = $1`,
        [email],
      );
      if (student.rows.length === 0) {
        results.push({ email, status: "not_found" });
        continue;
      }
      if (student.rows[0].role !== "student") {
        results.push({ email, status: "not_a_student" });
        continue;
      }

      try {
        await pool.query(
          `INSERT INTO enrollments (user_id, course_id) VALUES ($1, $2)`,
          [student.rows[0].id, id],
        );
        results.push({ email, status: "enrolled", name: student.rows[0].name });
      } catch (err) {
        if (err.code === "23505") {
          results.push({ email, status: "already_enrolled" });
        } else {
          results.push({ email, status: "error" });
        }
      }
    }

    res.status(201).json({ results });
  },
);

module.exports = router;