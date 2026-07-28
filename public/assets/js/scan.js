const token = localStorage.getItem("attendance_token");
const user = JSON.parse(localStorage.getItem("attendance_user") || "null");
if (!token || !user || user.role !== "student") {
  window.location.href = "/index.html";
}

document.getElementById("userTag").textContent = `${user.name} · ${user.role}`;
document.getElementById("logoutBtn").addEventListener("click", () => {
  localStorage.clear();
  window.location.href = "/index.html";
});

const statusEl = document.getElementById("status");
const pendingNoteEl = document.getElementById("pendingNote");
const video = document.getElementById("video");
const canvas = document.getElementById("canvas");
const ctx = canvas.getContext("2d");

const OFFLINE_QUEUE_KEY = "attendance_offline_queue";

let scanning = true;
let lastAttemptAt = 0;

function authHeaders() {
  return { "Content-Type": "application/json", Authorization: `Bearer ${token}` };
}

/** Decode a JWT payload without verifying it — the server verifies the
 *  signature; the client just needs the sessionId to send alongside it. */
function decodeSessionIdFromToken(jwtToken) {
  try {
    const payload = jwtToken.split(".")[1];
    const json = atob(payload.replace(/-/g, "+").replace(/_/g, "/"));
    return JSON.parse(json).sessionId;
  } catch (e) {
    return null;
  }
}

function getGeolocation() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error("no_geolocation"));
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy }),
      () => reject(new Error("permission_denied")),
      { enableHighAccuracy: true, timeout: 8000 }
    );
  });
}

function setStatus(kind, message) {
  statusEl.innerHTML = `<div class="statusline ${kind}">${message}</div>`;
}

function queueOffline(item) {
  const queue = JSON.parse(localStorage.getItem(OFFLINE_QUEUE_KEY) || "[]");
  queue.push(item);
  localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(queue));
  updatePendingNote();
}

function updatePendingNote() {
  const queue = JSON.parse(localStorage.getItem(OFFLINE_QUEUE_KEY) || "[]");
  if (queue.length > 0) {
    pendingNoteEl.style.display = "block";
    pendingNoteEl.textContent = `${queue.length} check-in${queue.length > 1 ? "s" : ""} waiting to sync…`;
  } else {
    pendingNoteEl.style.display = "none";
  }
}

async function syncOfflineQueue() {
  const queue = JSON.parse(localStorage.getItem(OFFLINE_QUEUE_KEY) || "[]");
  if (queue.length === 0) return;
  try {
    const res = await fetch("/attendance/sync", {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify({ items: queue }),
    });
    if (res.ok) {
      localStorage.removeItem(OFFLINE_QUEUE_KEY);
      updatePendingNote();
      setStatus("good", "Synced your queued check-ins.");
    }
  } catch (e) {
    // still offline, try again next time we detect connectivity
  }
}

window.addEventListener("online", syncOfflineQueue);

async function submitCheckin(qrToken) {
  const sessionId = decodeSessionIdFromToken(qrToken);
  if (!sessionId) {
    setStatus("bad", "That doesn't look like a valid attendance code.");
    return;
  }

  setStatus("neutral", "Confirming your location…");
  let geo;
  try {
    geo = await getGeolocation();
  } catch (e) {
    setStatus("bad", "Location access is required to check in.");
    return;
  }

  const fingerprint = await getDeviceFingerprint();
  const capturedAt = new Date().toISOString();

  try {
    const res = await fetch("/attendance/checkin", {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify({ token: qrToken, sessionId, geo, fingerprint }),
    });
    const data = await res.json();
    if (!res.ok) {
      setStatus("bad", describeError(data.error));
      return;
    }
    setStatus("good", "You're checked in.");
  } catch (networkErr) {
    // No connectivity — queue for sync instead of losing the attempt.
    queueOffline({ token: qrToken, sessionId, geo, fingerprint, capturedAt });
    setStatus("neutral", "No connection — saved and will sync automatically.");
  }
}

function describeError(code) {
  const messages = {
    qr_token_expired: "That code just expired — wait for the next one.",
    qr_token_invalid_signature: "That code isn't valid.",
    token_already_used: "You've already used this code.",
    out_of_range: "You're too far from the class location.",
    device_already_used_by_another_student: "This device already checked in another student.",
    already_checked_in: "You're already checked in for this session.",
    not_enrolled: "You're not enrolled in this course.",
    session_ended: "This session has ended.",
    geolocation_missing: "Enable location and try again.",
    fingerprint_missing: "Couldn't verify this device — try reloading.",
  };
  return messages[code] || "Couldn't check you in. Try scanning again.";
}

// ---- camera + jsQR loop ----
async function startCamera() {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
    video.srcObject = stream;
    await video.play();
    requestAnimationFrame(scanLoop);
  } catch (e) {
    setStatus("bad", "Camera access is required to scan.");
  }
}

function scanLoop() {
  if (!scanning) return;

  if (video.readyState === video.HAVE_ENOUGH_DATA) {
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const code = jsQR(imageData.data, imageData.width, imageData.height);

    const now = Date.now();
    if (code && now - lastAttemptAt > 3000) {
      lastAttemptAt = now;
      submitCheckin(code.data);
    }
  }
  requestAnimationFrame(scanLoop);
}

updatePendingNote();
syncOfflineQueue();
startCamera();
