import { useEffect, useState } from "react";
import { apiFetch } from "../../api/client";
import { useAuth } from "../../context/AuthContext";
import { listMyCourses } from "../../utils/courses";
import "../../components/data-table.css";
import "../../components/panel.css";

function pct(n) {
  return n == null ? "—" : `${Math.round(n * 100)}%`;
}

export default function InstructorReports() {
  const { user } = useAuth();
  const [courses, setCourses] = useState(null);
  const [courseId, setCourseId] = useState("");
  const [report, setReport] = useState(null);
  const [error, setError] = useState(null);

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
    setReport(null);
    setError(null);
    apiFetch(`/courses/${courseId}/reports`)
      .then(setReport)
      .catch(() => setError("Couldn't load the report for this course."));
  }, [courseId]);

  return (
    <div>
      <div className="page-header">
        <h2>Reports</h2>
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

          {error && <div className="statusline bad">{error}</div>}
          {!error && !report && <p className="hint">Loading…</p>}

          {report && (
            <>
              <div className="panel">
                <div className="row" style={{ gap: 32 }}>
                  <Stat label="Enrolled" value={report.enrolledCount} />
                  <Stat label="Sessions held" value={report.totalSessions} />
                </div>
              </div>

              <div className="panel">
                <h3>By session</h3>
                {report.sessions.length === 0 ? (
                  <div className="empty-state">No sessions held yet.</div>
                ) : (
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Present</th>
                        <th>Flagged</th>
                        <th>Attendance rate</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.sessions.map((s) => (
                        <tr key={s.id}>
                          <td className="mono">{new Date(s.starts_at).toLocaleDateString()}</td>
                          <td>{s.present_count}</td>
                          <td>{s.flagged_count}</td>
                          <td>{pct(s.attendanceRate)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>

              <div className="panel">
                <h3>By student</h3>
                {report.students.length === 0 ? (
                  <div className="empty-state">No students enrolled yet.</div>
                ) : (
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Student</th>
                        <th>Sessions attended</th>
                        <th>Attendance rate</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.students.map((s) => (
                        <tr key={s.id}>
                          <td>
                            {s.name}
                            <div className="hint" style={{ margin: 0 }}>
                              {s.email}
                            </div>
                          </td>
                          <td>{s.attended_count}</td>
                          <td>{pct(s.attendanceRate)}</td>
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

function Stat({ label, value }) {
  return (
    <div>
      <div className="hint" style={{ margin: 0 }}>
        {label}
      </div>
      <div style={{ fontFamily: "var(--font-display)", fontSize: "1.6rem", fontWeight: 600 }}>{value}</div>
    </div>
  );
}
