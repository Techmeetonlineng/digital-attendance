/**
 * Lightweight device fingerprint: combines a handful of stable browser
 * signals (not IP, not anything requiring special permission) into a
 * SHA-256 hash. Intentionally coarse — its job is to catch "same
 * device used for two different students in one session" (see
 * validationService.js Check 4 on the backend), not to uniquely
 * identify a person across the web.
 *
 * Ported as-is from public/assets/js/fingerprint.js so it produces the
 * same signal the backend's device-reuse check was built against.
 */
export async function getDeviceFingerprint() {
  const parts = [
    navigator.userAgent,
    navigator.language,
    String(new Date().getTimezoneOffset()),
    `${screen.width}x${screen.height}x${screen.colorDepth}`,
    String(navigator.hardwareConcurrency || "unknown"),
    canvasSignature(),
  ];

  const encoder = new TextEncoder();
  const data = encoder.encode(parts.join("|"));
  const hashBuffer = await crypto.subtle.digest("SHA-256", data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");
}

function canvasSignature() {
  try {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    canvas.width = 200;
    canvas.height = 40;
    ctx.textBaseline = "top";
    ctx.font = "14px 'IBM Plex Sans'";
    ctx.fillStyle = "#12213d";
    ctx.fillText("attendance-fp-v1", 2, 2);
    return canvas.toDataURL();
  } catch {
    return "canvas-unavailable";
  }
}
