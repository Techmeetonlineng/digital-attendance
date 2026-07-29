import { NavLink, Outlet } from "react-router-dom";
import { useAuth } from "../context/AuthContext";

const NAV_BY_ROLE = {
  student: [
    { to: "/student", label: "Scan", end: true },
    { to: "/student/history", label: "My attendance" },
  ],
  instructor: [
    { to: "/instructor", label: "Sessions", end: true },
    { to: "/instructor/courses", label: "Courses" },
    { to: "/instructor/reports", label: "Reports" },
  ],
  admin: [
    { to: "/admin", label: "Overview", end: true },
    { to: "/admin/users", label: "Users" },
    { to: "/admin/courses", label: "Courses" },
    { to: "/admin/audit-log", label: "Audit log" },
  ],
};

const SETTINGS_LINK = { to: "/settings", label: "Settings" };

export default function Layout() {
  const { user, logout } = useAuth();
  const items = NAV_BY_ROLE[user?.role] || [];

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true" />
          Attendance
        </div>

        <div className="role-tag mono">{user?.role}</div>

        <nav className="nav">
          {items.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) => "nav-link" + (isActive ? " active" : "")}
            >
              {item.label}
            </NavLink>
          ))}
          <NavLink
            to={SETTINGS_LINK.to}
            className={({ isActive }) => "nav-link" + (isActive ? " active" : "")}
          >
            {SETTINGS_LINK.label}
          </NavLink>
        </nav>

        <div className="sidebar-footer">
          <div className="user-name">{user?.name}</div>
          <div className="user-email mono">{user?.email}</div>
          <button className="logout" onClick={logout}>
            Log out
          </button>
        </div>
      </aside>

      <main className="content">
        <Outlet />
      </main>

      <style>{`
        .shell {
          display: flex;
          min-height: 100vh;
        }
        .sidebar {
          width: 240px;
          flex-shrink: 0;
          background: var(--ink);
          color: var(--paper);
          display: flex;
          flex-direction: column;
          padding: 24px 20px;
        }
        .brand {
          font-family: var(--font-display);
          font-weight: 600;
          font-size: 1.05rem;
          display: flex;
          align-items: center;
          gap: 8px;
        }
        .brand-mark {
          width: 10px;
          height: 10px;
          border-radius: 3px;
          background: var(--accent);
          display: inline-block;
        }
        .role-tag {
          margin-top: 6px;
          font-size: 0.72rem;
          text-transform: uppercase;
          letter-spacing: 0.08em;
          color: #9aa7bd;
        }
        .nav {
          display: flex;
          flex-direction: column;
          gap: 2px;
          margin-top: 28px;
        }
        .nav-link {
          color: #cdd4e0;
          text-decoration: none;
          padding: 9px 10px;
          border-radius: var(--radius-sm);
          font-size: 0.92rem;
        }
        .nav-link:hover {
          background: rgba(255, 255, 255, 0.06);
        }
        .nav-link.active {
          background: var(--accent);
          color: #fff;
        }
        .sidebar-footer {
          margin-top: auto;
          padding-top: 16px;
          border-top: 1px solid rgba(255, 255, 255, 0.12);
        }
        .user-name {
          font-size: 0.88rem;
          font-weight: 500;
        }
        .user-email {
          font-size: 0.75rem;
          color: #9aa7bd;
          margin-top: 2px;
          word-break: break-all;
        }
        .logout {
          margin-top: 12px;
          width: 100%;
          background: transparent;
          border: 1px solid rgba(255, 255, 255, 0.25);
          color: var(--paper);
          padding: 7px 10px;
          border-radius: var(--radius-sm);
          cursor: pointer;
        }
        .logout:hover {
          background: rgba(255, 255, 255, 0.08);
        }
        .content {
          flex: 1;
          padding: 32px 40px;
        }
        @media (max-width: 720px) {
          .shell { flex-direction: column; }
          .sidebar { width: 100%; }
        }
      `}</style>
    </div>
  );
}
