const { getRedis } = require("../config/redis");

/**
 * Fixed-window rate limiter backed by Redis. Keys on IP + an explicit
 * bucket name (not just the route), so login and register can share
 * infrastructure but have independent limits.
 *
 * Uses INCR + EXPIRE-if-new rather than a Lua script for simplicity;
 * under heavy concurrent load at the exact window boundary this can
 * over-count by a request or two, which is an acceptable trade for an
 * auth-endpoint brute-force guard (not a billing-grade limiter).
 */
function rateLimit({ bucket, maxAttempts, windowSeconds }) {
  return async (req, res, next) => {
    try {
      const redis = await getRedis();
      const key = `ratelimit:${bucket}:${req.ip}`;
      const count = await redis.incr(key);
      if (count === 1) {
        await redis.expire(key, windowSeconds);
      }
      if (count > maxAttempts) {
        const ttl = await redis.ttl(key);
        res.set("Retry-After", String(Math.max(ttl, 1)));
        return res.status(429).json({ error: "too_many_attempts", retryAfterSeconds: Math.max(ttl, 1) });
      }
      next();
    } catch (err) {
      // If Redis is unreachable, fail open rather than locking everyone
      // out of auth entirely — logged so it's visible in ops.
      console.error("Rate limiter error (failing open):", err.message);
      next();
    }
  };
}

module.exports = { rateLimit };
