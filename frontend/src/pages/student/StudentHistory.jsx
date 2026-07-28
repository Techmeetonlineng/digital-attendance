import { useEffect, useState } from "react";
import { apiFetch } from "../../api/client";
import StatusBadge from "../../components/StatusBadge";
import "../../components/data-table.css";

const PAGE_SIZE = 20;

function formatDateTime(iso) {
  if (!iso) return "—";
  return new Date(iso).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

export default function StudentHistory() {
  const [offset, setOffset] = useState(0);
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    apiFetch(`/attendance/mine?limit=${PAGE_SIZE}&offset=${offset}`)
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch(() => {
        if (!cancelled) setError("Couldn't load your attendance history. Try refreshing.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [offset]);

  return (
    <div>
      <h2>My attendance</h2>

      {loading && <p className="hint" style={{ marginTop: 16 }}>Loading…</p>}
      {error && <div className="statusline bad" style={{ marginTop: 16 }}>{error}</div>}

      {!loading && !error && data && (
        <>
          {data.attendance.length === 0 ? (
            <div className="empty-state" style={{ marginTop: 16 }}>
              No check-ins yet — scan a class code to get started.
            </div>
          ) : (
            <table className="data-table" style={{ marginTop: 16 }}>
              <thead>
                <tr>
                  <th>Course</th>
                  <th>Session</th>
                  <th>Checked in</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {data.attendance.map((row) => (
                  <tr key={row.id}>
                    <td>{row.course_name}</td>
                    <td className="mono">{formatDateTime(row.session_starts_at)}</td>
                    <td className="mono">{formatDateTime(row.scanned_at)}</td>
                    <td>
                      <StatusBadge status={row.status} />
                    </td>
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
