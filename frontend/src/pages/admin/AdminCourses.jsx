import { useEffect, useState } from "react";
import { apiFetch } from "../../api/client";
import "../../components/data-table.css";
import "../../components/panel.css";

const PAGE_SIZE = 20;

export default function AdminCourses() {
  const [offset, setOffset] = useState(0);
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    setError(null);
    apiFetch(`/admin/courses?limit=${PAGE_SIZE}&offset=${offset}`)
      .then(setData)
      .catch(() => setError("Couldn't load courses."));
  }, [offset]);

  return (
    <div>
      <div className="page-header">
        <h2>Courses</h2>
      </div>

      {error && <div className="statusline bad">{error}</div>}
      {!error && !data && <p className="hint">Loading…</p>}

      {data && (
        <>
          {data.courses.length === 0 ? (
            <div className="empty-state">No courses yet.</div>
          ) : (
            <table className="data-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Instructor</th>
                  <th>Created</th>
                </tr>
              </thead>
              <tbody>
                {data.courses.map((c) => (
                  <tr key={c.id}>
                    <td>{c.name}</td>
                    <td>
                      {c.instructor_name}
                      <div className="hint" style={{ margin: 0 }}>
                        {c.instructor_email}
                      </div>
                    </td>
                    <td className="mono">{new Date(c.created_at).toLocaleDateString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          <div className="pagination-bar">
            <span>
              {data.pagination.total} total · showing {offset + 1}–
              {Math.min(offset + PAGE_SIZE, data.pagination.total)}
            </span>
            <div style={{ display: "flex", gap: 8 }}>
              <button disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}>
                Previous
              </button>
              <button disabled={!data.pagination.hasMore} onClick={() => setOffset(offset + PAGE_SIZE)}>
                Next
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
