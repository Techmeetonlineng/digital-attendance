const pool = require("../config/db");
const { getRedis } = require("../config/redis");
const { isWithinRadius } = require("../utils/geo");
const qrService = require("./qrService");

/**
 * Runs the full four-check validation pipeline for a check-in attempt.
 * Returns { status: 'present' | 'flagged' | 'rejected', reason?, distanceM? }
 *
 * Checks, in order:
 *  1. Token valid and unexpired (signature + Redis TTL)
 *  2. Token not already consumed by this student
 *  3. Scan location within the session's geo radius
 *  4. Device fingerprint not already used by a *different* student
 *     in this session (defeats "one phone, many check-ins")
 */
async function validateCheckin({ token, studentId, geo, fingerprint, session }) {
  // Check 1: token validity
  const tokenResult = await qrService.verifyToken(token);
  if (!tokenResult.valid) {
    return { status: "rejected", reason: `qr_token_${tokenResult.reason}` };
  }
  if (tokenResult.sessionId !== session.id) {
    return { status: "rejected", reason: "token_session_mismatch" };
  }

  // Check 2: not already consumed by this student
  const firstUse = await qrService.markConsumed(tokenResult.jti, studentId);
  if (!firstUse) {
    return { status: "rejected", reason: "token_already_used" };
  }

  // Check 3: geolocation radius
  if (!geo || typeof geo.lat !== "number" || typeof geo.lng !== "number") {
    return { status: "rejected", reason: "geolocation_missing" };
  }
  const { withinRadius, distance } = isWithinRadius({
    sessionLat: session.geo_lat,
    sessionLng: session.geo_lng,
    radiusM: session.geo_radius_m,
    pointLat: geo.lat,
    pointLng: geo.lng,
    accuracyM: geo.accuracy || 0,
  });
  if (!withinRadius) {
    return { status: "rejected", reason: "out_of_range", distanceM: distance };
  }
  // Low-accuracy readings that still passed get flagged for instructor
  // review rather than silently trusted (open item from the design doc).
  const lowAccuracy = geo.accuracy && geo.accuracy > 50;

  // Check 4: fingerprint not reused by a different student this session
  if (!fingerprint) {
    return { status: "rejected", reason: "fingerprint_missing" };
  }
  const redis = await getRedis();
  const fingerprintKey = `session:${session.id}:fingerprint:${fingerprint}`;
  const existingUser = await redis.get(fingerprintKey);
  if (existingUser && existingUser !== studentId) {
    return { status: "rejected", reason: "device_already_used_by_another_student" };
  }
  await redis.set(fingerprintKey, studentId, { EX: 60 * 60 * 6 }); // survive the class period

  return {
    status: lowAccuracy ? "flagged" : "present",
    reason: lowAccuracy ? "low_geolocation_accuracy" : null,
    distanceM: distance,
  };
}

module.exports = { validateCheckin };
