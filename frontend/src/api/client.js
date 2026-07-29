const API_URL = import.meta.env.VITE_API_URL || "http://localhost:3000";
const TOKEN_KEY = "attendance_token";

// sessionStorage, not localStorage: scoped per tab rather than shared
// across every tab in the browser. That means a student, instructor,
// and admin can each be logged in simultaneously in separate tabs —
// with localStorage, logging into a second account in another tab
// would silently overwrite the first tab's session.
export function getToken() {
  return sessionStorage.getItem(TOKEN_KEY);
}

export function setToken(token) {
  if (token) sessionStorage.setItem(TOKEN_KEY, token);
  else sessionStorage.removeItem(TOKEN_KEY);
}

/**
 * Thin fetch wrapper: attaches the bearer token, parses JSON, and
 * throws an ApiError carrying the backend's { error, ...details }
 * body so callers can branch on `err.code` instead of re-parsing.
 */
class ApiError extends Error {
  constructor(status, body) {
    super(body?.error || "request_failed");
    this.status = status;
    this.code = body?.error || "request_failed";
    this.body = body || {};
  }
}

export async function apiFetch(path, { method = "GET", body, auth = true } = {}) {
  const headers = { "Content-Type": "application/json" };
  if (auth) {
    const token = getToken();
    if (token) headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(`${API_URL}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });

  const isJson = res.headers.get("content-type")?.includes("application/json");
  const data = isJson ? await res.json().catch(() => ({})) : null;

  if (!res.ok) {
    throw new ApiError(res.status, data);
  }
  return data;
}

export { ApiError };
