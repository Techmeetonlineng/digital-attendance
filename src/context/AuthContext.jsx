import { createContext, useContext, useEffect, useState, useCallback } from "react";
import { apiFetch, getToken, setToken } from "../api/client";

const AuthContext = createContext(null);

// The backend doesn't expose a "who am I" endpoint, so the user object
// is decoded from the JWT payload itself (id/role/name/email are all
// in there — see authService.login on the backend) and cached
// alongside the token. This avoids an extra round trip on every page
// load while still surviving a refresh.
const USER_KEY = "attendance_user";

function loadCachedUser() {
  try {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(loadCachedUser);
  const [ready, setReady] = useState(true);

  const persist = useCallback((token, nextUser) => {
    setToken(token);
    if (nextUser) localStorage.setItem(USER_KEY, JSON.stringify(nextUser));
    else localStorage.removeItem(USER_KEY);
    setUser(nextUser);
  }, []);

  const login = useCallback(
    async (email, password) => {
      const data = await apiFetch("/auth/login", {
        method: "POST",
        body: { email, password },
        auth: false,
      });
      persist(data.token, data.user);
      return data.user;
    },
    [persist]
  );

  const register = useCallback(async ({ name, email, password, role }) => {
    // Registration doesn't log the user in automatically — the backend
    // returns the created user, not a token — so the caller navigates
    // to /login afterward.
    return apiFetch("/auth/register", {
      method: "POST",
      body: { name, email, password, role },
      auth: false,
    });
  }, []);

  const logout = useCallback(() => {
    persist(null, null);
  }, [persist]);

  useEffect(() => {
    // If there's a cached user but no token (e.g. cleared manually),
    // don't trust the stale cache.
    if (user && !getToken()) setUser(null);
  }, [user]);

  return (
    <AuthContext.Provider value={{ user, ready, login, register, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
