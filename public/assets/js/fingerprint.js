/**
 * Lightweight device fingerprint: combines a handful of stable browser
 * signals (not IP, not anything requiring special permission) into a
 * SHA-256 hash. This is intentionally coarse — its job is to catch
 * "same device used for two different students in one session," not
 * to uniquely identify a person across the web.
 *
 * Signals used: user agent, language, timezone offset, screen size,
 * hardware concurrency, and a canvas rendering hash (varies by GPU/
 * driver/font rendering stack in a way that's stable per-device).
 */
async function getDeviceFingerprint() {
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
  } catch (e) {
    return "canvas-unavailable";
  }
}
