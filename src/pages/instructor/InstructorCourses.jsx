import { useEffect, useState } from "react";
import { apiFetch, ApiError } from "../../api/client";
import { useAuth } from "../../context/AuthContext";
import { listMyCourses } from "../../utils/courses";
import "../../components/data-table.css";
import "../../components/panel.css";
import "../../components/form.css";

export default function InstructorCourses() {
  const { user } = useAuth();
  const [courses, setCourses] = useState(null);
  const [error, setError] = useState(null);
  const [name, setName] = useState("");
  const [instructorId, setInstructorId] = useState("");
  const [instructors, setInstructors] = useState([]);
  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState(null);

  async function load() {
    try {
      setCourses(await listMyCourses(user));
    } catch {
      setError("Couldn't load courses.");
    }
  }

  useEffect(() => {
    load();
    // Admins pick which instructor a course belongs to — pull the
    // instructor roster once so that's a dropdown, not a typed UUID.
    if (user.role === "admin") {
      apiFetch("/admin/users?role=instructor&limit=200")
        .then((data) => setInstructors(data.users))
        .catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleCreate(e) {
    e.preventDefault();
    setFormError(null);
    if (!name.trim()) return;
    if (user.role === "admin" && !instructorId) {
      setFormError("Choose an instructor for this course.");
      return;
    }

    setCreating(true);
    try {
      await apiFetch("/courses", {
        method: "POST",
        body: user.role === "admin" ? { name, instructorId } : { name },
      });
      setName("");
      setInstructorId("");
      await load();
    } catch (err) {
      setFormError(err instanceof ApiError ? "Couldn't create the course." : "Network error — try again.");
    } finally {
      setCreating(false);
    }
  }

  return (
    <div>
      <div className="page-header">
        <h2>Courses</h2>
      </div>

      <div className="panel">
        <h3>New course</h3>
        <form onSubmit={handleCreate}>
          {formError && <div className="form-error">{formError}</div>}
          <div className="row">
            <div className="field">
              <label htmlFor="courseName">Course name</label>
              <input id="courseName" value={name} onChange={(e) => setName(e.target.value)} required />
            </div>
            {user.role === "admin" && (
              <div className="field">
                <label htmlFor="instructor">Instructor</label>
                <select id="instructor" value={instructorId} onChange={(e) => setInstructorId(e.target.value)}>
                  <option value="">Select…</option>
                  {instructors.map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.name} ({i.email})
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
          <button className="btn-primary-inline" type="submit" disabled={creating}>
            {creating ? "Creating…" : "Create course"}
          </button>
        </form>
      </div>

      <div className="panel">
        <h3>Your courses</h3>
        {error && <div className="statusline bad">{error}</div>}
        {!error && !courses && <p className="hint">Loading…</p>}
        {!error && courses && courses.length === 0 && (
          <div className="empty-state">No courses yet — create one above.</div>
        )}
        {!error && courses && courses.length > 0 && (
          <table className="data-table">
            <thead>
              <tr>
                <th>Name</th>
                {user.role === "admin" && <th>Instructor</th>}
                <th>Created</th>
              </tr>
            </thead>
            <tbody>
              {courses.map((c) => (
                <tr key={c.id}>
                  <td>{c.name}</td>
                  {user.role === "admin" && <td>{c.instructor_name}</td>}
                  <td className="mono">{new Date(c.created_at).toLocaleDateString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
