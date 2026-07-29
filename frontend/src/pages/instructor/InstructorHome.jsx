import { useEffect, useState, useCallback, useRef } from "react";
import { apiFetch, ApiError } from "../../api/client";
import { useAuth } from "../../context/AuthContext";
import { listMyCourses } from "../../utils/courses";
import QrCountdown from "../../components/QrCountdown";
import StatusBadge from "../../components/StatusBadge";
import "../../components/data-table.css";
import "../../components/panel.css";
import "../../components/form.css";

const ROSTER_POLL_MS = 6000;

// GET /sessions/:id now exists, so the active session's own details
// can be re-fetched after a reload instead of relying purely on the
// localStorage cache from creation. The cache is kept as a fallback —
// useful the instant a session is created (before any refetch is
// needed) and if the network is briefly unavailable on load.
function sessionStorageKey(courseId) {
  return `active_session:${courseId}`;
}

function loadStoredSession(courseId) {
  try {
    const raw = localStorage.getItem(sessionStorageKey(courseId));
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export default function InstructorHome() {
  const { user } = useAuth();
  const [courses, setCourses] = useState(null);
  const [courseId, setCourseId] = useState("");
  const [session, setSession] = useState(null);
  const [starting, setStarting] = useState(false);
  const [formError, setFormError] = useState(null);
  const [geo, setGeo] = useState({ lat: "", lng: "" });
  const [radiusM, setRadiusM] = useState(60);
  const [roster, setRoster] = useState(null);
  const [ending, setEnding] = useState(false);
  const pollRef = useRef(null);

  useEffect(() => {
    listMyCourses(user)
      .then((list) => {
        setCourses(list);
        if (list.length > 0) setCourseId(list[0].id);
      })
      .catch(() => setCourses([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!courseId) return;
    const cached = loadStoredSession(courseId);
    setSession(cached);
    setRoster(null);

    if (cached) {
      apiFetch(`/sessions/${cached.id}`)
        .then((data) => {
          const stillActive = !data.session.ends_at || new Date(data.session.ends_at) > new Date();
          if (!stillActive) {
            localStorage.removeItem(sessionStorageKey(courseId));
            setSession(null);
            return;
          }
          setSession(data.session);
          localStorage.setItem(sessionStorageKey(courseId), JSON.stringify(data.session));
        })
        .catch(() => {
          // couldn't refresh (offline, or the session was deleted) —
          // keep showing the cached copy rather than clearing the view
        });
    }
  }, [courseId]);

  const loadRoster = useCallback(async (sessionId) => {
    try {
      const data = await apiFetch(`/sessions/${sessionId}/attendance?limit=200`);
      setRoster(data.attendance);
    } catch {
      // leave the last-known roster on screen rather than clearing it
    }
  }, []);

  useEffect(() => {
    clearInterval(pollRef.current);
    if (session) {
      loadRoster(session.id);
      pollRef.current = setInterval(() => loadRoster(session.id), ROSTER_POLL_MS);
    }
    return () => clearInterval(pollRef.current);
  }, [session, loadRoster]);

  function useMyLocation() {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition((pos) => {
      setGeo({ lat: pos.coords.latitude.toFixed(6), lng: pos.coords.longitude.toFixed(6) });
    });
  }

  async function handleStart(e) {
    e.preventDefault();
    setFormError(null);
    if (geo.lat === "" || geo.lng === "") {
      setFormError("Set the class location first.");
      return;
    }

    setStarting(true);
    try {
      const data = await apiFetch("/sessions", {
        method: "POST",
        body: {
          courseId,
          geoLat: parseFloat(geo.lat),
          geoLng: parseFloat(geo.lng),
          geoRadiusM: Number(radiusM) || 60,
        },
      });
      localStorage.setItem(sessionStorageKey(courseId), JSON.stringify(data.session));
      setSession(data.session);
    } catch (err) {
      setFormError(err instanceof ApiError ? "Couldn't start the session." : "Network error — try again.");
    } finally {
      setStarting(false);
    }
  }

  async function handleEnd() {
    if (!session) return;
    setEnding(true);
    try {
      await apiFetch(`/sessions/${session.id}/end`, { method: "PATCH" });
    } catch {
      // even if the request failed, treat the session as over locally —
      // retrying an already-ended session is a harmless no-op server-side
    }
    localStorage.removeItem(sessionStorageKey(courseId));
    setSession(null);
    setEnding(false);
  }

  const selectedCourse = courses?.find((c) => c.id === courseId);

  return (
    <div>
      <div className="page-header">
        <h2>Sessions</h2>
      </div>

      {courses && courses.length === 0 && (
        <div className="empty-state">
          No courses yet — create one under <strong>Courses</strong> first.
        </div>
      )}

      {courses && courses.length > 0 && (
        <>
          <div className="panel">
            <div className="field" style={{ maxWidth: 320 }}>
              <label htmlFor="course">Course</label>
              <select id="course" value={courseId} onChange={(e) => setCourseId(e.target.value)}>
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {!session && (
            <div className="panel">
              <h3>Start a session</h3>
              <form onSubmit={handleStart}>
                {formError && <div className="form-error">{formError}</div>}
                <div className="row">
                  <div className="field">
                    <label htmlFor="lat">Latitude</label>
                    <input
                      id="lat"
                      type="number"
                      step="any"
                      value={geo.lat}
                      onChange={(e) => setGeo((g) => ({ ...g, lat: e.target.value }))}
                      required
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="lng">Longitude</label>
                    <input
                      id="lng"
                      type="number"
                      step="any"
                      value={geo.lng}
                      onChange={(e) => setGeo((g) => ({ ...g, lng: e.target.value }))}
                      required
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="radius">Radius (m)</label>
                    <input
                      id="radius"
                      type="number"
                      min="1"
                      value={radiusM}
                      onChange={(e) => setRadiusM(e.target.value)}
                    />
                  </div>
                </div>
                <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
                  <button className="btn-primary-inline" type="submit" disabled={starting}>
                    {starting ? "Starting…" : "Start session"}
                  </button>
                  <button type="button" className="btn-secondary" onClick={useMyLocation}>
                    Use my location
                  </button>
                </div>
              </form>
            </div>
          )}

          {session && (
            <>
              <div className="panel" style={{ textAlign: "center" }}>
                <h3>
                  {selectedCourse?.name} · <span className="mono">radius {session.geo_radius_m}m</span>
                </h3>
                <QrCountdown sessionId={session.id} onSessionEnded={handleEnd} />
                <button className="btn-danger" style={{ marginTop: 18 }} onClick={handleEnd} disabled={ending}>
                  {ending ? "Ending…" : "End session"}
                </button>
              </div>

              <div className="panel">
                <h3>Live roster{roster ? ` (${roster.length})` : ""}</h3>
                {!roster && <p className="hint">Loading…</p>}
                {roster && roster.length === 0 && (
                  <div className="empty-state">No check-ins yet.</div>
                )}
                {roster && roster.length > 0 && (
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Student</th>
                        <th>Checked in</th>
                        <th>Status</th>
                        <th>Source</th>
                      </tr>
                    </thead>
                    <tbody>
                      {roster.map((r) => (
                        <tr key={r.id}>
                          <td>
                            {r.student_name}
                            <div className="hint" style={{ margin: 0 }}>
                              {r.student_email}
                            </div>
                          </td>
                          <td className="mono">{new Date(r.scanned_at).toLocaleTimeString()}</td>
                          <td>
                            <StatusBadge status={r.status} />
                          </td>
                          <td className="mono">{r.sync_source}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
