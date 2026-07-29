import { useEffect, useState } from "react";
import { apiFetch } from "../../api/client";
import "../../components/data-table.css";
import "../../components/panel.css";
import "../../components/form.css";

const PAGE_SIZE = 25;

export default function AdminAuditLog() {
  const [targetId, setTargetId] = useState("");
  const [appliedTargetId, setAppliedTargetId] = useState("");
  const [offset, setOffset] = useState(0);
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    setError(null);
    const query = new URLSearchParams({ limit: PAGE_SIZE, offset });
    if (appliedTargetId) query.set("targetId", appliedTargetId);
    apiFetch(`/admin/audit-log?${query}`)
      .then(setData)
      .catch(() => setError("Couldn't load the audit log."));
  }, [appliedTargetId, offset]);

  function applyFilter(e) {
    e.preventDefault();
    setOffset(0);
    setAppliedTargetId(targetId.trim());
  }

  return (
    <div>
      <div className="page-header">
        <h2>Audit log</h2>
      </div>

      <div className="panel">
        <form onSubmit={applyFilter} style={{ display: "flex", gap: 10, alignItems: "flex-end" }}>
          <div className="field" style={{ marginBottom: 0, flex: 1 }}>
            <label htmlFor="targetId">Filter by target user ID</label>
            <input
              id="targetId"
              placeholder="Paste a user ID, or leave blank for everything"
              value={targetId}
              onChange={(e) => setTargetId(e.target.value)}
            />
          </div>
          <button className="btn-secondary" type="submit">
            Apply
          </button>
          {appliedTargetId && (
            <button
              type="button"
              className="btn-secondary"
              onClick={() => {
                setTargetId("");
                setAppliedTargetId("");
                setOffset(0);
              }}
            >
              Clear
            </button>
          )}
        </form>
      </div>

      {error && <div className="statusline bad">{error}</div>}
      {!error && !data && <p className="hint">Loading…</p>}

      {data && (
        <>
          {data.entries.length === 0 ? (
            <div className="empty-state">No matching audit entries.</div>
          ) : (
            <table className="data-table">
              <thead>
                <tr>
                  <th>When</th>
                  <th>Actor</th>
                  <th>Action</th>
                  <th>Target</th>
                  <th>Details</th>
                </tr>
              </thead>
              <tbody>
                {data.entries.map((e) => (
                  <tr key={e.id}>
                    <td className="mono">{new Date(e.created_at).toLocaleString()}</td>
                    <td className="mono">{e.actor_email}</td>
                    <td>{e.action}</td>
                    <td className="mono">{e.target_email || "—"}</td>
                    <td>{e.details ? JSON.stringify(e.details) : "—"}</td>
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
