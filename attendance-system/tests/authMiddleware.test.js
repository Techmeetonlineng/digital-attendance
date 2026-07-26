process.env.JWT_SECRET = "test_secret_for_auth_middleware_tests";

const mockRedisClient = { get: jest.fn() };
jest.mock("../src/config/redis", () => ({ getRedis: jest.fn().mockResolvedValue(mockRedisClient) }));

const jwt = require("jsonwebtoken");
const { requireAuth, REVOKED_KEY_PREFIX } = require("../src/middleware/auth");

function mockReqRes(token) {
  const req = { headers: token ? { authorization: `Bearer ${token}` } : {} };
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn().mockReturnThis() };
  const next = jest.fn();
  return { req, res, next };
}

function validToken(sub = "user-1", role = "student") {
  return jwt.sign({ sub, role, name: "Test User" }, process.env.JWT_SECRET, { expiresIn: "1h" });
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe("requireAuth", () => {
  test("rejects with no token", async () => {
    const { req, res, next } = mockReqRes(null);
    await requireAuth(req, res, next);
    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({ error: "missing_token" });
    expect(next).not.toHaveBeenCalled();
  });

  test("rejects an invalid/tampered token", async () => {
    const { req, res, next } = mockReqRes("not.a.valid.token");
    await requireAuth(req, res, next);
    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({ error: "invalid_token" });
    expect(next).not.toHaveBeenCalled();
  });

  test("allows a valid, non-revoked token through", async () => {
    mockRedisClient.get.mockResolvedValue(null); // not revoked
    const { req, res, next } = mockReqRes(validToken("user-1"));
    await requireAuth(req, res, next);
    expect(next).toHaveBeenCalled();
    expect(req.user.sub).toBe("user-1");
    expect(mockRedisClient.get).toHaveBeenCalledWith(`${REVOKED_KEY_PREFIX}user-1`);
  });

  test("rejects a signature-valid token whose account has been revoked", async () => {
    mockRedisClient.get.mockResolvedValue("1"); // revoked flag is set
    const { req, res, next } = mockReqRes(validToken("user-1"));
    await requireAuth(req, res, next);
    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({ error: "account_deactivated" });
    expect(next).not.toHaveBeenCalled();
  });

  test("fails open (allows the request) if Redis errors out during the revocation check", async () => {
    mockRedisClient.get.mockRejectedValue(new Error("connection refused"));
    const { req, res, next } = mockReqRes(validToken("user-1"));
    await requireAuth(req, res, next);
    expect(next).toHaveBeenCalled();
    expect(res.status).not.toHaveBeenCalled();
  });
});
