const token = localStorage.getItem("attendance_token");
const user = JSON.parse(localStorage.getItem("attendance_user") || "null");
if (!token || !user || user.role === "student") {
  window.location.href = "/index.html";
}

/**
 * Escapes a string for safe insertion into innerHTML. Every value that
 * ultimately came from user input (names, emails, course titles — none
 * of which are sanitized server-side beyond "is this field non-empty")
 * MUST go through this before being interpolated into an innerHTML
 * template string. Uses the browser's own serializer via textContent,
 * rather than a hand-rolled regex replace, so it can't miss an edge case.
 */
function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = str ?? "";
  return div.innerHTML;
}

document.getElementById("userTag").textContent = `${user.name} · ${user.role}`;
document.getElementById("logoutBtn").addEventListener("click", () => {
  localStorage.clear();
  window.location.href = "/index.html";
});

function authHeaders() {
  return { "Content-Type": "application/json", Authorization: `Bearer ${token}` };
}

let currentCourseId = null;
let currentSessionId = null;
let qrTimer = null;
let rosterTimer = null;

// ---- Courses ----
async function loadCourses() {
  const res = await fetch("/courses", { headers: authHeaders() });
  const data = await res.json();
  const select = document.getElementById("courseSelect");
  select.innerHTML = data.courses.length
    ? data.courses.map((c) => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join("")
    : `<option value="">— none yet —</option>`;
  currentCourseId = data.courses.length ? data.courses[0].id : null;
  loadEnrollments();
}

document.getElementById("createCourseBtn").addEventListener("click", async () => {
  const name = document.getElementById("newCourseName").value.trim();
  if (!name) return;
  const res = await fetch("/courses", {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({ name }),
  });
  if (res.ok) {
    document.getElementById("newCourseName").value = "";
    await loadCourses();
  }
});

document.getElementById("courseSelect").addEventListener("change", (e) => {
  currentCourseId = e.target.value || null;
  loadEnrollments();
});

document.getElementById("deleteCourseBtn").addEventListener("click", async () => {
  if (!currentCourseId) return;
  const select = document.getElementById("courseSelect");
  const courseName = select.options[select.selectedIndex]?.textContent || "this course";
  if (!confirm(`Delete "${courseName}"? This permanently removes its sessions, roster, and attendance records. This can't be undone.`)) {
    return;
  }
  const res = await fetch(`/courses/${currentCourseId}`, {
    method: "DELETE",
    headers: authHeaders(),
  });
  if (res.ok || res.status === 204) {
    currentCourseId = null;
    await loadCourses();
  }
});

// ---- Roster / enrollments ----
async function loadEnrollments() {
  const body = document.getElementById("enrollBody");
  const empty = document.getElementById("enrollEmpty");
  if (!currentCourseId) {
    body.innerHTML = "";
    empty.style.display = "block";
    return;
  }
  const res = await fetch(`/courses/${currentCourseId}/enrollments?limit=200`, { headers: authHeaders() });
  if (!res.ok) return;
  const data = await res.json();
  if (data.enrollments.length === 0) {
    body.innerHTML = "";
    empty.style.display = "block";
    return;
  }
  empty.style.display = "none";
  body.innerHTML = data.enrollments
    .map(
      (s) => `<tr>
        <td>${escapeHtml(s.name)}</td>
        <td class="mono" style="font-size:12px;">${escapeHtml(s.email)}</td>
        <td><button class="secondary" style="padding:4px 10px; font-size:12px;" onclick="removeStudent('${s.id}')">Remove</button></td>
      </tr>`
    )
    .join("");
}

async function removeStudent(studentId) {
  if (!currentCourseId) return;
  await fetch(`/courses/${currentCourseId}/enrollments/${studentId}`, {
    method: "DELETE",
    headers: authHeaders(),
  });
  loadEnrollments();
}

document.getElementById("enrollBtn").addEventListener("click", async () => {
  const email = document.getElementById("studentEmail").value.trim();
  const statusEl = document.getElementById("enrollStatus");
  if (!currentCourseId) {
    statusEl.innerHTML = `<div class="statusline bad">Add or select a course first.</div>`;
    return;
  }
  if (!email) return;

  const res = await fetch(`/courses/${currentCourseId}/enrollments`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({ email }),
  });
  const data = await res.json();
  if (!res.ok) {
    const messages = {
      student_not_found: "No student account with that email.",
      user_is_not_a_student: "That email belongs to a non-student account.",
      already_enrolled: "That student is already enrolled.",
    };
    statusEl.innerHTML = `<div class="statusline bad">${messages[data.error] || "Could not enroll student."}</div>`;
    return;
  }
  document.getElementById("studentEmail").value = "";
  statusEl.innerHTML = `<div class="statusline good">Enrolled ${escapeHtml(data.enrolled.name)}.</div>`;
  loadEnrollments();
});

/** Pulls email-looking tokens out of pasted text — works whether it's
 *  a plain one-per-line list or a CSV with an email column, without
 *  needing the user to tell us which. */
function extractEmails(text) {
  const matches = text.match(/[^\s,;"]+@[^\s,;"]+\.[^\s,;"]+/g) || [];
  return [...new Set(matches.map((e) => e.trim().toLowerCase()))];
}

document.getElementById("bulkEnrollBtn").addEventListener("click", async () => {
  const raw = document.getElementById("bulkEmails").value;
  const statusEl = document.getElementById("bulkEnrollStatus");
  if (!currentCourseId) {
    statusEl.innerHTML = `<div class="statusline bad">Add or select a course first.</div>`;
    return;
  }
  const emails = extractEmails(raw);
  if (emails.length === 0) {
    statusEl.innerHTML = `<div class="statusline bad">Paste at least one email address.</div>`;
    return;
  }

  statusEl.innerHTML = `<div class="statusline neutral">Enrolling ${emails.length} students…</div>`;
  const res = await fetch(`/courses/${currentCourseId}/enrollments/bulk`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({ emails }),
  });
  const data = await res.json();
  if (!res.ok) {
    statusEl.innerHTML = `<div class="statusline bad">${data.error || "Could not process the list."}</div>`;
    return;
  }

  const enrolled = data.results.filter((r) => r.status === "enrolled").length;
  const already = data.results.filter((r) => r.status === "already_enrolled").length;
  const problems = data.results.filter((r) => r.status === "not_found" || r.status === "not_a_student");

  let summary = `<div class="statusline ${problems.length ? "neutral" : "good"}">
    ${enrolled} enrolled${already ? `, ${already} already enrolled` : ""}${problems.length ? `, ${problems.length} couldn't be added` : ""}.
  </div>`;
  if (problems.length) {
    summary += `<p class="hint" style="margin-top:8px;">${problems
      .map((p) => `${escapeHtml(p.email)} (${p.status === "not_found" ? "no account" : "not a student"})`)
      .join(", ")}</p>`;
  }
  statusEl.innerHTML = summary;
  document.getElementById("bulkEmails").value = "";
  loadEnrollments();
});

// ---- Session start ----
document.getElementById("startSessionBtn").addEventListener("click", () => {
  const statusEl = document.getElementById("sessionStatus");
  if (!currentCourseId) {
    statusEl.innerHTML = `<div class="statusline bad">Add or select a course first.</div>`;
    return;
  }
  if (!navigator.geolocation) {
    statusEl.innerHTML = `<div class="statusline bad">This browser can't provide location.</div>`;
    return;
  }

  statusEl.innerHTML = `<div class="statusline neutral">Getting your location…</div>`;
  navigator.geolocation.getCurrentPosition(
    async (pos) => {
      const res = await fetch("/sessions", {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({
          courseId: currentCourseId,
          geoLat: pos.coords.latitude,
          geoLng: pos.coords.longitude,
          geoRadiusM: 60,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        statusEl.innerHTML = `<div class="statusline bad">${data.error || "Could not start session."}</div>`;
        return;
      }
      currentSessionId = data.session.id;
      statusEl.innerHTML = `<div class="statusline good">Session live. Location locked in.</div>`;
      document.getElementById("qrCard").style.display = "block";
      document.getElementById("rosterCard").style.display = "block";
      startQrRotation();
      startRosterPolling();
    },
    () => {
      statusEl.innerHTML = `<div class="statusline bad">Location permission is required to start a session.</div>`;
    }
  );
});

document.getElementById("endSessionBtn").addEventListener("click", async () => {
  if (!currentSessionId) return;
  if (!confirm("End this session now? Students won't be able to check in after this.")) return;

  const res = await fetch(`/sessions/${currentSessionId}/end`, {
    method: "PATCH",
    headers: authHeaders(),
  });
  if (res.ok) {
    clearTimeout(qrTimer?.timeout);
    clearInterval(qrTimer?.countdownInterval);
    showSessionEnded();
  }
});

// ---- QR rotation with countdown ring ----
const RING_RADIUS = 130;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;
const ringEl = document.getElementById("ringProgress");
ringEl.style.strokeDasharray = `${RING_CIRCUMFERENCE}`;

function animateRing(ttlSeconds) {
  ringEl.style.transition = "none";
  ringEl.style.strokeDashoffset = "0";
  // force reflow so the "none" transition actually applies before we re-enable it
  void ringEl.getBoundingClientRect();
  ringEl.style.transition = `stroke-dashoffset ${ttlSeconds}s linear`;
  ringEl.style.strokeDashoffset = `${RING_CIRCUMFERENCE}`;
}

function showSessionEnded() {
  document.getElementById("countdownVal").textContent = "0";
  document.querySelector(".countdown-label").innerHTML = `<strong style="color:var(--accent-bad);">Session ended</strong>`;
  document.getElementById("endSessionBtn").disabled = true;
  document.getElementById("endSessionBtn").textContent = "Session ended";
}

async function fetchQr() {
  const res = await fetch(`/sessions/${currentSessionId}/qr`, {
    method: "POST",
    headers: authHeaders(),
  });
  if (res.status === 410) {
    showSessionEnded();
    return "ended";
  }
  if (!res.ok) return "retry"; // transient failure — try again next tick
  const data = await res.json();
  document.getElementById("qrImage").src = data.qrImageDataUrl;
  animateRing(data.ttlSeconds);

  let remaining = data.ttlSeconds;
  document.getElementById("countdownVal").textContent = remaining;
  clearInterval(qrTimer.countdownInterval);
  qrTimer.countdownInterval = setInterval(() => {
    remaining -= 1;
    document.getElementById("countdownVal").textContent = Math.max(remaining, 0);
    if (remaining <= 0) clearInterval(qrTimer.countdownInterval);
  }, 1000);

  return data.ttlSeconds;
}

async function startQrRotation() {
  qrTimer = { countdownInterval: null };
  const tick = async () => {
    const outcome = await fetchQr();
    if (outcome === "ended") {
      clearInterval(qrTimer.countdownInterval);
      return; // stop the loop for good — a new session needs a fresh start
    }
    const delaySeconds = typeof outcome === "number" ? outcome : 20; // "retry" or unexpected — fall back to a 20s check
    qrTimer.timeout = setTimeout(tick, delaySeconds * 1000);
  };
  tick();
}

// ---- Live roster polling ----
function startRosterPolling() {
  const poll = async () => {
    const res = await fetch(`/sessions/${currentSessionId}/attendance?limit=200`, { headers: authHeaders() });
    if (!res.ok) return;
    const data = await res.json();
    renderRoster(data.attendance);
  };
  poll();
  rosterTimer = setInterval(poll, 4000);
}

function renderRoster(records) {
  const body = document.getElementById("rosterBody");
  const empty = document.getElementById("rosterEmpty");
  document.getElementById("rosterCount").textContent = `${records.length} checked in`;

  if (records.length === 0) {
    body.innerHTML = "";
    empty.style.display = "block";
    return;
  }
  empty.style.display = "none";
  body.innerHTML = records
    .map((r) => {
      const pillClass = r.status === "present" ? "good" : r.status === "flagged" ? "live" : "bad";
      const time = new Date(r.scanned_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      return `<tr>
        <td>${escapeHtml(r.student_name)}</td>
        <td><span class="pill ${pillClass}">${r.status}</span></td>
        <td class="mono">${time}</td>
      </tr>`;
    })
    .join("");
}

loadCourses();
