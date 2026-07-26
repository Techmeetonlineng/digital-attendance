const EARTH_RADIUS_M = 6371000;

function toRad(deg) {
  return (deg * Math.PI) / 180;
}

/**
 * Great-circle distance between two lat/lng points, in meters.
 */
function distanceMeters(lat1, lng1, lat2, lng2) {
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_M * c;
}

/**
 * Checks whether a scan point falls within a session's allowed radius.
 * Accounts for the device's reported GPS accuracy by extending the
 * effective radius — a low-accuracy reading near the boundary is treated
 * generously rather than auto-rejected (see design note on indoor GPS).
 */
function isWithinRadius({ sessionLat, sessionLng, radiusM, pointLat, pointLng, accuracyM = 0 }) {
  const distance = distanceMeters(sessionLat, sessionLng, pointLat, pointLng);
  const effectiveRadius = radiusM + Math.min(accuracyM, radiusM); // cap the leniency
  return {
    withinRadius: distance <= effectiveRadius,
    distance: Math.round(distance),
  };
}

module.exports = { distanceMeters, isWithinRadius };
