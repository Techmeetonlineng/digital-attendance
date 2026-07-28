const pool = require("../config/db");

/**
 * Records an admin action. Deliberately fire-and-forget-tolerant: if
 * the audit write itself fails, that's logged to stderr but does NOT
 * fail the underlying admin action — losing an audit record is bad,
 * but blocking a legitimate deactivation/role-change because the audit
 * table had a hiccup would be worse. This mirrors the fail-open stance
 * taken elsewhere in this codebase (rate limiters, revocation checks)
 * for the same reason: a secondary safety mechanism failing shouldn't
 * take down the primary operation.
 */
async function recordAdminAction({ actor, action, target, details = null }) {
  try {
    await pool.query(
      `INSERT INTO admin_audit_log (actor_id, actor_email, action, target_id, target_email, details)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        actor.sub,
        // Tokens issued before this field was added to the JWT payload
        // won't carry it — falls back rather than violating the NOT
        // NULL constraint and breaking an in-flight session on upgrade.
        actor.email || "unknown (pre-upgrade token)",
        action,
        target.id,
        target.email || null,
        details,
      ]
    );
  } catch (err) {
    console.error(`Failed to write audit log for action "${action}":`, err.message);
  }
}

module.exports = { recordAdminAction };
