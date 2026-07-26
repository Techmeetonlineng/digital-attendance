const jwt = require("jsonwebtoken");
const { getRedis } = require("../config/redis");

const REVOKED_KEY_PREFIX = "revoked-user:";

/**
 * Checks the JWT itself (signature + expiry), then a lightweight Redis
 * revocation flag — this is what actually closes the gap where
 * deactivating a user previously only blocked *future* logins while
 * leaving already-issued tokens valid until they naturally expired.
 *
 * The Redis check is a single key lookup (fast, not a Postgres round
 * trip) so it's cheap enough to run on every authenticated request.
 * If Redis itself is unreachable, this fails open — falls back to
 * "JWT signature/expiry only" rather than taking down all
 * authentication because of a Redis blip. That's a deliberate
 * availability/security tradeoff, matching how the rate limiters in
 * this codebase already behave, and it's the same tradeoff either way:
 * without this check at all (the previous state), a revoked token was
 * *always* honored until expiry; with Redis down, it's honored only
 * until Redis comes back. Strictly better, never worse.
 */
async function requireAuth(req, res, next) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: "missing_token" });

  let decoded;
  try {
    decoded = jwt.verify(token, process.env.JWT_SECRET);
  } catch (err) {
    return res.status(401).json({ error: "invalid_token" });
  }

  try {
    const redis = await getRedis();
    const revoked = await redis.get(`${REVOKED_KEY_PREFIX}${decoded.sub}`);
    if (revoked) {
      return res.status(401).json({ error: "account_deactivated" });
    }
  } catch (err) {
    console.error("Revocation check failed, failing open:", err.message);
  }

  req.user = decoded;
  next();
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ error: "forbidden" });
    }
    next();
  };
}

module.exports = { requireAuth, requireRole, REVOKED_KEY_PREFIX };
