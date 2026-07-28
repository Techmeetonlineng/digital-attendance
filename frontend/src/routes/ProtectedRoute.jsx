import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "../context/AuthContext";

/**
 * Gates a route behind login, and optionally behind a set of allowed
 * roles. A logged-in user hitting a route they don't have the role
 * for is bounced to their own dashboard rather than shown a 403 page —
 * there's nowhere useful for them to go from a bare error screen.
 */
export function ProtectedRoute({ roles, children }) {
  const { user } = useAuth();
  const location = useLocation();

  if (!user) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }
  if (roles && !roles.includes(user.role)) {
    return <Navigate to={`/${user.role}`} replace />;
  }
  return children;
}
