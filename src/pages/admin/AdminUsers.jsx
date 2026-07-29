import { useEffect, useState } from "react";
import { apiFetch, ApiError } from "../../api/client";
import { useAuth } from "../../context/AuthContext";
import "../../components/data-table.css";
import "../../components/panel.css";

const PAGE_SIZE = 20;
const ROLES = ["student", "instructor", "admin"];

export default function AdminUsers() {
  const { user: currentUser } = useAuth();
  const [roleFilter, setRoleFilter] = useState("");
  const [offset, setOffset] = useState(0);
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [actionError, setActionError] = useState(null);

  async function load() {
    setError(null);
    try {
      const query = new URLSearchParams({ limit: PAGE_SIZE, offset });
      if (roleFilter) query.set("role", roleFilter);
      const res = await apiFetch(`/admin/users?${query}`);
      setData(res);
    } catch {
      setError("Couldn't load users.");
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roleFilter, offset]);

  async function changeRole(id, role) {
    setBusyId(id);
    setActionError(null);
    try {
      await apiFetch(`/admin/users/${id}/role`, { method: "PATCH", body: { role } });
      await load();
    } catch (err) {
      setActionError(err instanceof ApiError ? "Couldn't change that user's role." : "Network error.");
    } finally {
      setBusyId(null);
    }
  }

  async function toggleActive(u) {
    setBusyId(u.id);
    setActionError(null);
    try {
      await apiFetch(`/admin/users/${u.id}/${u.is_active ? "deactivate" : "reactivate"}`, { method: "PATCH" });
      await load();
    } catch (err) {
      setActionError(err instanceof ApiError ? "Couldn't update that user's status." : "Network error.");
    } finally {
      setBusyId(null);
    }
  }

  async function deleteUser(u) {
    if (!window.confirm(`Permanently delete ${u.name} (${u.email})? This can't be undone.`)) return;
    setBusyId(u.id);
    setActionError(null);
    try {
      await apiFetch(`/admin/users/${u.id}`, { method: "DELETE" });
      await load();
    } catch (err) {
      if (err instanceof ApiError && err.code === "instructor_has_courses") {
        setActionError(`${u.name} still owns courses — reassign or delete those first, or deactivate instead.`);
      } else {
        setActionError("Couldn't delete that user.");
      }
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div>
      <div className="page-header">
        <h2>Users</h2>
        <select
          value={roleFilter}
          onChange={(e) => {
            setRoleFilter(e.target.value);
            setOffset(0);
          }}
          style={{ padding: "8px 12px", borderRadius: "var(--radius-sm)", border: "1px solid var(--line)" }}
        >
          <option value="">All roles</option>
          {ROLES.map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </select>
      </div>

      {actionError && <div className="statusline bad">{actionError}</div>}
      {error && <div className="statusline bad">{error}</div>}
      {!error && !data && <p className="hint">Loading…</p>}

      {data && (
        <>
          <table className="data-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Email</th>
                <th>Role</th>
                <th>Status</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {data.users.map((u) => {
                const isSelf = u.id === currentUser.id;
                const busy = busyId === u.id;
                return (
                  <tr key={u.id}>
                    <td>{u.name}</td>
                    <td className="mono">{u.email}</td>
                    <td>
                      <select
                        value={u.role}
                        disabled={isSelf || busy}
                        onChange={(e) => changeRole(u.id, e.target.value)}
                        style={{ padding: "4px 8px", borderRadius: "var(--radius-sm)", border: "1px solid var(--line)" }}
                      >
                        {ROLES.map((r) => (
                          <option key={r} value={r}>
                            {r}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <span className={`status-badge ${u.is_active ? "present" : "rejected"}`}>
                        {u.is_active ? "Active" : "Deactivated"}
                      </span>
                    </td>
                    <td>
                      {!isSelf && (
                        <div style={{ display: "flex", gap: 8 }}>
                          <button className="btn-secondary" disabled={busy} onClick={() => toggleActive(u)}>
                            {u.is_active ? "Deactivate" : "Reactivate"}
                          </button>
                          <button className="btn-danger" disabled={busy} onClick={() => deleteUser(u)}>
                            Delete
                          </button>
                        </div>
                      )}
                      {isSelf && <span className="hint" style={{ margin: 0 }}>You</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>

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
