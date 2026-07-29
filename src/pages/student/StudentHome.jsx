import { useEffect, useRef, useState } from "react";
import { apiFetch, ApiError } from "../../api/client";
import { getDeviceFingerprint } from "../../utils/fingerprint";
import { decodeJwtPayload } from "../../utils/jwt";
import { enqueueCheckin, queueLength, syncOfflineQueue } from "../../utils/offlineQueue";
import "./scan.css";

const ERROR_MESSAGES = {
  qr_token_expired: "That code just expired — wait for the next one.",
  qr_token_invalid_signature: "That code isn't valid.",
  token_session_mismatch: "That code belongs to a different session.",
  token_already_used: "You've already used this code.",
  out_of_range: "You're too far from the class location.",
  device_already_used_by_another_student: "This device already checked in another student.",
  already_checked_in: "You're already checked in for this session.",
  not_enrolled: "You're not enrolled in this course.",
  session_ended: "This session has ended.",
  session_not_found: "That session no longer exists.",
  geolocation_missing: "Enable location and try again.",
  fingerprint_missing: "Couldn't verify this device — try reloading.",
};

function describeError(code) {
  return ERROR_MESSAGES[code] || "Couldn't check you in. Try scanning again.";
}

function getGeolocation() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error("no_geolocation"));
    navigator.geolocation.getCurrentPosition(
      (pos) =>
        resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy }),
      () => reject(new Error("permission_denied")),
      { enableHighAccuracy: true, timeout: 8000 }
    );
  });
}

// A code stays on screen for this long before another scan of it is
// attempted, so holding the camera steady over the same QR doesn't
// fire a dozen requests a second.
const RESCAN_COOLDOWN_MS = 3000;

export default function StudentScan() {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const scanningRef = useRef(true);
  const lastAttemptAtRef = useRef(0);

  const [status, setStatus] = useState({ kind: "neutral", message: "Point your camera at the instructor's screen." });
  const [pending, setPending] = useState(queueLength());
  const [cameraError, setCameraError] = useState(null);

  async function trySync() {
    try {
      const result = await syncOfflineQueue();
      if (result.synced > 0) {
        setPending(queueLength());
        setStatus({ kind: "good", message: `Synced ${result.synced} queued check-in${result.synced > 1 ? "s" : ""}.` });
      }
    } catch {
      // still offline, or the server rejected the batch — leave it queued
    }
  }

  async function submitCheckin(qrToken) {
    const payload = decodeJwtPayload(qrToken);
    const sessionId = payload?.sessionId;
    if (!sessionId) {
      setStatus({ kind: "bad", message: "That doesn't look like a valid attendance code." });
      return;
    }

    setStatus({ kind: "neutral", message: "Confirming your location…" });
    let geo;
    try {
      geo = await getGeolocation();
    } catch {
      setStatus({ kind: "bad", message: "Location access is required to check in." });
      return;
    }

    const fingerprint = await getDeviceFingerprint();
    const capturedAt = new Date().toISOString();

    try {
      await apiFetch("/attendance/checkin", {
        method: "POST",
        body: { token: qrToken, sessionId, geo, fingerprint },
      });
      setStatus({ kind: "good", message: "You're checked in." });
    } catch (err) {
      if (err instanceof ApiError) {
        setStatus({ kind: "bad", message: describeError(err.code) });
        return;
      }
      // Not an API error — a real network failure. Queue instead of
      // losing the attempt.
      const len = enqueueCheckin({ token: qrToken, sessionId, geo, fingerprint, capturedAt });
      setPending(len);
      setStatus({ kind: "neutral", message: "No connection — saved and will sync automatically." });
    }
  }

  function scanLoop() {
    if (!scanningRef.current) return;
    const video = videoRef.current;
    const canvas = canvasRef.current;

    if (video && canvas && video.readyState === video.HAVE_ENOUGH_DATA && window.jsQR) {
      const ctx = canvas.getContext("2d");
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const code = window.jsQR(imageData.data, imageData.width, imageData.height);

      const now = Date.now();
      if (code && now - lastAttemptAtRef.current > RESCAN_COOLDOWN_MS) {
        lastAttemptAtRef.current = now;
        submitCheckin(code.data);
      }
    }
    requestAnimationFrame(scanLoop);
  }

  useEffect(() => {
    scanningRef.current = true;
    trySync();
    window.addEventListener("online", trySync);

    let stream;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
          requestAnimationFrame(scanLoop);
        }
      } catch {
        setCameraError("Camera access is required to scan. Check your browser permissions and reload.");
      }
    })();

    return () => {
      scanningRef.current = false;
      window.removeEventListener("online", trySync);
      stream?.getTracks().forEach((t) => t.stop());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div>
      <h2>Scan the class code</h2>
      <p className="hint">Point your camera at the instructor's screen.</p>

      <div className="viewfinder">
        <video ref={videoRef} playsInline muted />
        <canvas ref={canvasRef} style={{ display: "none" }} />
        <span className="corner tl" />
        <span className="corner tr" />
        <span className="corner bl" />
        <span className="corner br" />
      </div>

      {cameraError && <div className={`statusline bad`}>{cameraError}</div>}
      <div className={`statusline ${status.kind}`}>{status.message}</div>

      {pending > 0 && (
        <p className="pending-note mono">
          {pending} check-in{pending > 1 ? "s" : ""} waiting to sync…
        </p>
      )}
    </div>
  );
}
