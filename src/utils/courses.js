import { apiFetch } from "../api/client";

/**
 * GET /courses filters by `instructor_id = req.user.sub`, which is
 * correct for an instructor but returns an empty list for an admin
 * (admins aren't the instructor_id on any course themselves). Until
 * that's fixed on the backend, admins get routed to the system-wide
 * /admin/courses endpoint instead. Both are normalized to the same
 * shape here so callers don't need to care which one ran.
 */
export async function listMyCourses(user) {
  if (user.role === "admin") {
    const data = await apiFetch("/admin/courses?limit=200");
    return data.courses;
  }
  const data = await apiFetch("/courses");
  return data.courses;
}
