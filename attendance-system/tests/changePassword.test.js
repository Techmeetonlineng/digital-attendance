const mockPool = { query: jest.fn() };
jest.mock("../src/config/db", () => mockPool);

const bcrypt = require("bcryptjs");
const { changePassword } = require("../src/services/authService");

beforeEach(() => {
  jest.clearAllMocks();
});

describe("changePassword", () => {
  test("rejects when the current password doesn't match", async () => {
    const realHash = await bcrypt.hash("actualCurrentPassword", 10);
    mockPool.query.mockResolvedValueOnce({ rows: [{ id: "u1", password_hash: realHash }] });

    const result = await changePassword({
      userId: "u1",
      currentPassword: "wrongGuess",
      newPassword: "brandNewPassword123",
    });

    expect(result).toBe(false);
    // Only the SELECT should have run — no UPDATE on a failed verification.
    expect(mockPool.query).toHaveBeenCalledTimes(1);
  });

  test("updates the password hash when the current password matches", async () => {
    const realHash = await bcrypt.hash("actualCurrentPassword", 10);
    mockPool.query
      .mockResolvedValueOnce({ rows: [{ id: "u1", password_hash: realHash }] }) // SELECT
      .mockResolvedValueOnce({ rows: [] }); // UPDATE

    const result = await changePassword({
      userId: "u1",
      currentPassword: "actualCurrentPassword",
      newPassword: "brandNewPassword123",
    });

    expect(result).toBe(true);
    expect(mockPool.query).toHaveBeenCalledTimes(2);

    // Confirm the UPDATE call actually got a *new* hash, not the old one,
    // and that the new hash genuinely verifies against the new password.
    const updateCall = mockPool.query.mock.calls[1];
    expect(updateCall[0]).toMatch(/UPDATE users SET password_hash/);
    const newHash = updateCall[1][0];
    expect(newHash).not.toBe(realHash);
    await expect(bcrypt.compare("brandNewPassword123", newHash)).resolves.toBe(true);
  });

  test("throws if the user doesn't exist", async () => {
    mockPool.query.mockResolvedValueOnce({ rows: [] });
    await expect(
      changePassword({ userId: "nonexistent", currentPassword: "x", newPassword: "y" })
    ).rejects.toThrow("user_not_found");
  });
});
