import { apiFetch } from "../api/client";

/**
 * Instructors get their own courses from GET /courses. Admins are
 * routed to GET /admin/courses instead — not because /courses is
 * broken for them anymore (that bug is fixed), but because
 * /admin/courses is system-wide, paginated, and joins in the
 * instructor's name/email, which the admin Courses/Sessions/Reports
 * pages need to display and plain /courses doesn't provide.
 */
export async function listMyCourses(user) {
  if (user.role === "admin") {
    const data = await apiFetch("/admin/courses?limit=200");
    return data.courses;
  }
  const data = await apiFetch("/courses");
  return data.courses;
}
