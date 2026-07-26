const mockPool = { query: jest.fn() };
jest.mock("../src/config/db", () => mockPool);

const { recordAdminAction } = require("../src/utils/auditLog");

beforeEach(() => {
  jest.clearAllMocks();
});

describe("recordAdminAction", () => {
  test("writes actor, action, target, and details to the audit table", async () => {
    mockPool.query.mockResolvedValue({ rows: [] });

    await recordAdminAction({
      actor: { sub: "admin-1", email: "admin@school.edu" },
      action: "user.role_changed",
      target: { id: "user-2", email: "bob@school.edu" },
      details: { newRole: "instructor" },
    });

    expect(mockPool.query).toHaveBeenCalledTimes(1);
    const [sql, params] = mockPool.query.mock.calls[0];
    expect(sql).toMatch(/INSERT INTO admin_audit_log/);
    expect(params).toEqual([
      "admin-1",
      "admin@school.edu",
      "user.role_changed",
      "user-2",
      "bob@school.edu",
      { newRole: "instructor" },
    ]);
  });

  test("falls back gracefully when the actor's token predates the email field", async () => {
    mockPool.query.mockResolvedValue({ rows: [] });

    await recordAdminAction({
      actor: { sub: "admin-1" }, // no email — simulates an old token
      action: "user.deactivated",
      target: { id: "user-2", email: "bob@school.edu" },
    });

    const [, params] = mockPool.query.mock.calls[0];
    expect(params[1]).toBe("unknown (pre-upgrade token)");
  });

  test("does not throw if the audit write itself fails — logging a failure shouldn't block the admin action", async () => {
    mockPool.query.mockRejectedValue(new Error("connection refused"));

    await expect(
      recordAdminAction({
        actor: { sub: "admin-1", email: "admin@school.edu" },
        action: "user.deleted",
        target: { id: "user-2" },
      })
    ).resolves.toBeUndefined(); // doesn't reject, doesn't throw
  });
});
