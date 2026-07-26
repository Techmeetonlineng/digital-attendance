process.env.JWT_SECRET = "test_secret_for_unit_tests";
process.env.QR_TOKEN_TTL_SECONDS = "5";

const mockRedisClient = {
  set: jest.fn(),
  get: jest.fn(),
};

jest.mock("../src/config/db", () => ({ query: jest.fn().mockResolvedValue({ rows: [] }) }));
jest.mock("../src/config/redis", () => ({ getRedis: jest.fn().mockResolvedValue(mockRedisClient) }));

const jwt = require("jsonwebtoken");
const qrService = require("../src/services/qrService");

beforeEach(() => {
  jest.clearAllMocks();
});

describe("issueToken", () => {
  test("signs a JWT carrying the session id and stores it in Redis with a TTL", async () => {
    mockRedisClient.set.mockResolvedValue("OK");

    const { token, jti, ttlSeconds } = await qrService.issueToken("session-123");

    expect(ttlSeconds).toBe(5);
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    expect(decoded.sessionId).toBe("session-123");
    expect(decoded.jti).toBe(jti);

    expect(mockRedisClient.set).toHaveBeenCalledWith(
      `qr:${jti}`,
      "session-123",
      expect.objectContaining({ EX: 5 })
    );
  });

  test("produces a QR image data URL", async () => {
    mockRedisClient.set.mockResolvedValue("OK");
    const { qrImageDataUrl } = await qrService.issueToken("session-123");
    expect(qrImageDataUrl).toMatch(/^data:image\/png;base64,/);
  });
});

describe("verifyToken", () => {
  test("accepts a token that is still live in Redis", async () => {
    const { token, jti } = await qrService.issueToken("session-abc");
    mockRedisClient.get.mockResolvedValue("session-abc");

    const result = await qrService.verifyToken(token);
    expect(result.valid).toBe(true);
    expect(result.sessionId).toBe("session-abc");
    expect(result.jti).toBe(jti);
  });

  test("rejects a token whose Redis key has expired, even if the JWT itself hasn't", async () => {
    const { token } = await qrService.issueToken("session-abc");
    mockRedisClient.get.mockResolvedValue(null); // TTL expired / key evicted

    const result = await qrService.verifyToken(token);
    expect(result.valid).toBe(false);
    expect(result.reason).toBe("expired");
  });

  test("rejects a tampered token", async () => {
    const result = await qrService.verifyToken("not.a.validtoken");
    expect(result.valid).toBe(false);
    expect(result.reason).toBe("invalid_signature");
  });

  test("rejects an actually-expired JWT", async () => {
    const expiredToken = jwt.sign({ sessionId: "s1", jti: "j1" }, process.env.JWT_SECRET, {
      expiresIn: -10, // already expired
    });
    const result = await qrService.verifyToken(expiredToken);
    expect(result.valid).toBe(false);
    expect(result.reason).toBe("expired");
  });
});

describe("markConsumed", () => {
  test("returns true the first time a student consumes a token (Redis NX succeeds)", async () => {
    mockRedisClient.set.mockResolvedValue("OK");
    const result = await qrService.markConsumed("jti-1", "student-1");
    expect(result).toBe(true);
    expect(mockRedisClient.set).toHaveBeenCalledWith(
      "qr:jti-1:consumed:student-1",
      "1",
      expect.objectContaining({ NX: true })
    );
  });

  test("returns false on a repeat attempt (Redis NX fails because key exists)", async () => {
    mockRedisClient.set.mockResolvedValue(null); // NX conflict
    const result = await qrService.markConsumed("jti-1", "student-1");
    expect(result).toBe(false);
  });
});
