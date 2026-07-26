const jwt = require("jsonwebtoken");
const QRCode = require("qrcode");
const { v4: uuidv4 } = require("uuid");
const pool = require("../config/db");
const { getRedis } = require("../config/redis");

const TTL_SECONDS = parseInt(process.env.QR_TOKEN_TTL_SECONDS || "20", 10);

/**
 * Issues a new short-lived QR token for a session.
 * The token is a signed JWT (so validity can be checked without a DB hit)
 * but its *live* validity window is enforced by Redis TTL — once the key
 * expires, the token is dead even if the JWT signature still checks out.
 * This is what makes the code "dynamic": the dashboard calls this on a
 * timer (every TTL_SECONDS) and swaps the displayed QR image.
 */
async function issueToken(sessionId) {
  const jti = uuidv4();
  const expiresAt = new Date(Date.now() + TTL_SECONDS * 1000);

  const token = jwt.sign({ sessionId, jti }, process.env.JWT_SECRET, {
    expiresIn: TTL_SECONDS,
  });

  const redis = await getRedis();
  await redis.set(`qr:${jti}`, sessionId, { EX: TTL_SECONDS });

  await pool.query(
    `INSERT INTO qr_tokens (id, session_id, token, issued_at, expires_at)
     VALUES ($1, $2, $3, now(), $4)`,
    [jti, sessionId, token, expiresAt]
  );

  const qrImageDataUrl = await QRCode.toDataURL(token, { margin: 1, width: 320 });

  return { token, jti, expiresAt, qrImageDataUrl, ttlSeconds: TTL_SECONDS };
}

/**
 * Verifies signature + expiry, and confirms the token is still "live"
 * in Redis (belt-and-suspenders against clock skew / manual replay).
 * Returns { valid, sessionId, jti, reason }.
 */
async function verifyToken(token) {
  let decoded;
  try {
    decoded = jwt.verify(token, process.env.JWT_SECRET);
  } catch (err) {
    return { valid: false, reason: err.name === "TokenExpiredError" ? "expired" : "invalid_signature" };
  }

  const redis = await getRedis();
  const liveSessionId = await redis.get(`qr:${decoded.jti}`);
  if (!liveSessionId) {
    return { valid: false, reason: "expired" };
  }

  return { valid: true, sessionId: decoded.sessionId, jti: decoded.jti };
}

/**
 * Marks a token as consumed by a specific student, preventing reuse of
 * the same token by the same student (Check 2 in the validation flow).
 * Uses a Redis SET with NX so this is atomic under concurrent requests.
 */
async function markConsumed(jti, studentId) {
  const redis = await getRedis();
  const result = await redis.set(`qr:${jti}:consumed:${studentId}`, "1", {
    EX: TTL_SECONDS + 60, // outlive the token itself for audit purposes
    NX: true,
  });
  return result === "OK"; // false means it was already consumed
}

module.exports = { issueToken, verifyToken, markConsumed, TTL_SECONDS };
