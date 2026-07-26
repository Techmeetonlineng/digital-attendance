const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function isValidEmail(email) {
  return typeof email === "string" && EMAIL_RE.test(email.trim());
}

function isValidPassword(password) {
  return typeof password === "string" && password.length >= 8;
}

// Self-registration is deliberately restricted to these two roles.
// "admin" is intentionally excluded — admin accounts must be created
// through a separate, trusted process (e.g. direct DB insert or a
// future invite-only endpoint), never via the public /auth/register
// form. Without this restriction anyone could POST role: "admin" and
// grant themselves full access.
const SELF_REGISTERABLE_ROLES = ["student", "instructor"];

module.exports = { isValidEmail, isValidPassword, SELF_REGISTERABLE_ROLES };
