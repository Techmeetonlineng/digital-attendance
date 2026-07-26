const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const pool = require("../config/db");

async function register({ name, email, password, role }) {
  const passwordHash = await bcrypt.hash(password, 10);
  const { rows } = await pool.query(
    `INSERT INTO users (name, email, password_hash, role)
     VALUES ($1, $2, $3, $4)
     RETURNING id, name, email, role`,
    [name, email, passwordHash, role]
  );
  return rows[0];
}

async function login({ email, password }) {
  const { rows } = await pool.query(`SELECT * FROM users WHERE email = $1`, [email]);
  const user = rows[0];
  if (!user) return { success: false, reason: "invalid_credentials" };

  const match = await bcrypt.compare(password, user.password_hash);
  if (!match) return { success: false, reason: "invalid_credentials" };

  // Checked after the password match (not before) so a deactivated
  // account doesn't leak "this email exists" info via a different
  // error path than a wrong password would.
  if (!user.is_active) return { success: false, reason: "deactivated" };

  const token = jwt.sign(
    { sub: user.id, role: user.role, name: user.name, email: user.email },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRES_IN || "8h" }
  );

  return {
    success: true,
    token,
    user: { id: user.id, name: user.name, email: user.email, role: user.role },
  };
}

/**
 * Changes a user's password after verifying their current one. Returns
 * true on success, false if the current password didn't match (kept
 * distinct from "user not found" — this function assumes the caller is
 * already authenticated as that user, so a lookup failure would be a
 * genuinely unexpected state, not a normal auth failure to handle quietly).
 */
async function changePassword({ userId, currentPassword, newPassword }) {
  const { rows } = await pool.query(`SELECT * FROM users WHERE id = $1`, [userId]);
  const user = rows[0];
  if (!user) throw new Error("user_not_found");

  const match = await bcrypt.compare(currentPassword, user.password_hash);
  if (!match) return false;

  const newHash = await bcrypt.hash(newPassword, 10);
  await pool.query(`UPDATE users SET password_hash = $1 WHERE id = $2`, [newHash, userId]);
  return true;
}

module.exports = { register, login, changePassword };
