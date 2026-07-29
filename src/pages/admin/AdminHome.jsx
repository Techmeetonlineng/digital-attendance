import { useEffect, useState } from "react";
import { apiFetch } from "../../api/client";
import "../../components/panel.css";

export default function AdminHome() {
  const [stats, setStats] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    apiFetch("/admin/dashboard")
      .then(setStats)
      .catch(() => setError("Couldn't load dashboard stats."));
  }, []);

  return (
    <div>
      <div className="page-header">
        <h2>Overview</h2>
      </div>

      {error && <div className="statusline bad">{error}</div>}
      {!error && !stats && <p className="hint">Loading…</p>}

      {stats && (
        <div className="stat-grid">
          <StatCard label="Students" value={stats.students} />
          <StatCard label="Instructors" value={stats.instructors} />
          <StatCard label="Courses" value={stats.courses} />
          <StatCard label="Active sessions" value={stats.activeSessions} />
        </div>
      )}

      <style>{`
        .stat-grid {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
          gap: 16px;
        }
        .stat-card {
          background: var(--surface);
          border: 1px solid var(--line);
          border-radius: var(--radius-md);
          padding: 20px;
        }
        .stat-value {
          font-family: var(--font-display);
          font-size: 2rem;
          font-weight: 700;
          margin-top: 6px;
        }
      `}</style>
    </div>
  );
}

function StatCard({ label, value }) {
  return (
    <div className="stat-card">
      <div className="hint" style={{ margin: 0 }}>
        {label}
      </div>
      <div className="stat-value">{value}</div>
    </div>
  );
}
