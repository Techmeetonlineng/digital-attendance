import { useState } from "react";
import { apiFetch, ApiError } from "../api/client";
import { useAuth } from "../context/AuthContext";
import "../components/panel.css";
import "../components/form.css";

const ERROR_MESSAGES = {
  current_password_incorrect: "That current password isn't right.",
  weak_password: "New password must be at least 8 characters.",
  missing_fields: "Fill in both fields.",
  too_many_attempts: "Too many attempts. Try again in a few minutes.",
};

export default function Settings() {
  const { user } = useAuth();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(false);
  const [saving, setSaving] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setError(null);
    setSuccess(false);

    if (newPassword !== confirmPassword) {
      setError("New password and confirmation don't match.");
      return;
    }

    setSaving(true);
    try {
      await apiFetch("/auth/password", {
        method: "PATCH",
        body: { currentPassword, newPassword },
      });
      setSuccess(true);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
    } catch (err) {
      setError(err instanceof ApiError ? ERROR_MESSAGES[err.code] || "Couldn't change your password." : "Network error — try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div>
      <div className="page-header">
        <h2>Settings</h2>
      </div>

      <div className="panel" style={{ maxWidth: 420 }}>
        <h3>Account</h3>
        <p className="hint" style={{ marginTop: -6, marginBottom: 16 }}>
          {user.name} · <span className="mono">{user.email}</span> · {user.role}
        </p>

        <h3>Change password</h3>
        <form onSubmit={handleSubmit}>
          {error && <div className="form-error">{error}</div>}
          {success && (
            <div className="statusline good" style={{ maxWidth: "none", marginBottom: 16 }}>
              Password updated.
            </div>
          )}

          <div className="field">
            <label htmlFor="currentPassword">Current password</label>
            <input
              id="currentPassword"
              type="password"
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              required
            />
          </div>

          <div className="field">
            <label htmlFor="newPassword">New password</label>
            <input
              id="newPassword"
              type="password"
              autoComplete="new-password"
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              required
            />
          </div>

          <div className="field">
            <label htmlFor="confirmPassword">Confirm new password</label>
            <input
              id="confirmPassword"
              type="password"
              autoComplete="new-password"
              minLength={8}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              required
            />
          </div>

          <button className="btn-primary-inline" type="submit" disabled={saving}>
            {saving ? "Saving…" : "Update password"}
          </button>
        </form>
      </div>
    </div>
  );
}
