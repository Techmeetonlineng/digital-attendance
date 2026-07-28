const express = require("express");
const authService = require("../services/authService");
const { rateLimit } = require("../middleware/rateLimit");
const { getRedis } = require("../config/redis");
const { isValidEmail, isValidPassword, SELF_REGISTERABLE_ROLES } = require("../utils/validators");
const { requireAuth } = require("../middleware/auth");

const router = express.Router();

// Looser limit — mainly guards against automated bulk account creation.
const registerLimiter = rateLimit({ bucket: "register", maxAttempts: 10, windowSeconds: 60 * 60 });

// Tighter limit — this is the brute-force guard on password login.
// Keyed per-IP.
const loginLimiterByIp = rateLimit({ bucket: "login", maxAttempts: 8, windowSeconds: 15 * 60 });

// A distributed attacker spreads guesses across many IPs but is still
// targeting one account — this catches that case by keying on the
// submitted email instead of the caller's address. Deliberately looser
// than the IP limit (20 vs 8) since a mistyped password from a shared
// office/campus IP shouldn't lock out everyone behind it.
async function loginLimiterByEmail(req, res, next) {
  const email = (req.body?.email || "").toLowerCase().trim();
  if (!email) return next(); // let the normal missing_fields check handle this

  try {
    const redis = await getRedis();
    const key = `ratelimit:login-email:${email}`;
    const count = await redis.incr(key);
    if (count === 1) await redis.expire(key, 15 * 60);
    if (count > 20) {
      const ttl = await redis.ttl(key);
      res.set("Retry-After", String(Math.max(ttl, 1)));
      return res.status(429).json({ error: "too_many_attempts", retryAfterSeconds: Math.max(ttl, 1) });
    }
    next();
  } catch (err) {
    console.error("Per-account rate limiter error (failing open):", err.message);
    next();
  }
}

// Same idea as loginLimiterByEmail, but for endpoints where the caller
// is already authenticated (so we key on their user id, not an email
// field that may not exist in the request body — e.g. password change
// doesn't send "email" at all, so re-using loginLimiterByEmail there
// would silently key on an empty string and no-op).
function accountLimiter(bucket, maxAttempts, windowSeconds) {
  return async (req, res, next) => {
    if (!req.user?.sub) return next(); // requireAuth should already have rejected this
    try {
      const redis = await getRedis();
      const key = `ratelimit:${bucket}:${req.user.sub}`;
      const count = await redis.incr(key);
      if (count === 1) await redis.expire(key, windowSeconds);
      if (count > maxAttempts) {
        const ttl = await redis.ttl(key);
        res.set("Retry-After", String(Math.max(ttl, 1)));
        return res.status(429).json({ error: "too_many_attempts", retryAfterSeconds: Math.max(ttl, 1) });
      }
      next();
    } catch (err) {
      console.error("Account rate limiter error (failing open):", err.message);
      next();
    }
  };
}
const passwordChangeLimiter = accountLimiter("password-change", 8, 15 * 60);

router.post("/register", registerLimiter, async (req, res) => {
  const { name, email, password, role } = req.body;
  if (!name || !email || !password || !role) {
    return res.status(400).json({ error: "missing_fields" });
  }
  if (!isValidEmail(email)) {
    return res.status(400).json({ error: "invalid_email" });
  }
  if (!isValidPassword(password)) {
    return res.status(400).json({ error: "weak_password", minLength: 8 });
  }
  if (!SELF_REGISTERABLE_ROLES.includes(role)) {
    return res.status(400).json({ error: "invalid_role" });
  }
  try {
    const user = await authService.register({ name, email: email.trim().toLowerCase(), password, role });
    res.status(201).json({ user });
  } catch (err) {
    if (err.code === "23505") return res.status(409).json({ error: "email_taken" });
    console.error(err);
    res.status(500).json({ error: "internal_error" });
  }
});

router.post("/login", loginLimiterByIp, loginLimiterByEmail, async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) return res.status(400).json({ error: "missing_fields" });

  const result = await authService.login({ email: email.trim().toLowerCase(), password });
  if (!result.success) {
    const statusCode = result.reason === "deactivated" ? 403 : 401;
    return res.status(statusCode).json({ error: result.reason });
  }

  res.json({ token: result.token, user: result.user });
});

// requireAuth must run before passwordChangeLimiter, since the limiter
// reads req.user.sub — order matters here.
router.patch("/password", requireAuth, loginLimiterByIp, passwordChangeLimiter, async (req, res) => {
  const { currentPassword, newPassword } = req.body;
  if (!currentPassword || !newPassword) {
    return res.status(400).json({ error: "missing_fields" });
  }
  if (!isValidPassword(newPassword)) {
    return res.status(400).json({ error: "weak_password", minLength: 8 });
  }

  const success = await authService.changePassword({
    userId: req.user.sub,
    currentPassword,
    newPassword,
  });
  if (!success) {
    return res.status(401).json({ error: "current_password_incorrect" });
  }

  res.json({ status: "password_updated" });
});

module.exports = router;
