/** Decodes a JWT payload without verifying it — the server verifies
 *  the signature; the client just needs the sessionId embedded in a
 *  scanned QR token to send alongside the check-in request. */
export function decodeJwtPayload(jwt) {
  try {
    const payload = jwt.split(".")[1];
    const json = atob(payload.replace(/-/g, "+").replace(/_/g, "/"));
    return JSON.parse(json);
  } catch {
    return null;
  }
}
