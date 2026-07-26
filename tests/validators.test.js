const { isValidEmail, isValidPassword, SELF_REGISTERABLE_ROLES } = require("../src/utils/validators");

describe("isValidEmail", () => {
  test("accepts well-formed emails", () => {
    expect(isValidEmail("alice@school.edu")).toBe(true);
    expect(isValidEmail("a.b+c@sub.example.co")).toBe(true);
  });

  test("rejects obviously malformed input", () => {
    expect(isValidEmail("not-an-email")).toBe(false);
    expect(isValidEmail("missing@domain")).toBe(false);
    expect(isValidEmail("@nodomain.com")).toBe(false);
    expect(isValidEmail("")).toBe(false);
    expect(isValidEmail(undefined)).toBe(false);
  });
});

describe("isValidPassword", () => {
  test("accepts passwords of 8+ characters", () => {
    expect(isValidPassword("password123")).toBe(true);
    expect(isValidPassword("exactly8")).toBe(true);
  });

  test("rejects short or missing passwords", () => {
    expect(isValidPassword("short")).toBe(false);
    expect(isValidPassword("")).toBe(false);
    expect(isValidPassword(undefined)).toBe(false);
  });
});

describe("SELF_REGISTERABLE_ROLES", () => {
  test("allows student and instructor", () => {
    expect(SELF_REGISTERABLE_ROLES).toContain("student");
    expect(SELF_REGISTERABLE_ROLES).toContain("instructor");
  });

  // This is the important one: it's the regression test for the
  // privilege-escalation gap where anyone could previously POST
  // role: "admin" to /auth/register and grant themselves admin access.
  test("does NOT allow self-registration as admin", () => {
    expect(SELF_REGISTERABLE_ROLES).not.toContain("admin");
  });
});
