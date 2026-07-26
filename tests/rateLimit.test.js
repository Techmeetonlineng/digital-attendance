const mockRedisClient = {
  incr: jest.fn(),
  expire: jest.fn(),
  ttl: jest.fn(),
};

jest.mock("../src/config/redis", () => ({ getRedis: jest.fn().mockResolvedValue(mockRedisClient) }));

const { rateLimit } = require("../src/middleware/rateLimit");

function mockReqRes(overrides = {}) {
  const req = { ip: "1.2.3.4", body: {}, ...overrides };
  const res = {
    status: jest.fn().mockReturnThis(),
    json: jest.fn().mockReturnThis(),
    set: jest.fn().mockReturnThis(),
  };
  const next = jest.fn();
  return { req, res, next };
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe("rateLimit", () => {
  test("allows requests under the limit and sets expiry only on first request", async () => {
    const middleware = rateLimit({ bucket: "test", maxAttempts: 5, windowSeconds: 60 });
    mockRedisClient.incr.mockResolvedValue(1);

    const { req, res, next } = mockReqRes();
    await middleware(req, res, next);

    expect(mockRedisClient.expire).toHaveBeenCalledWith("ratelimit:test:1.2.3.4", 60);
    expect(next).toHaveBeenCalled();
    expect(res.status).not.toHaveBeenCalled();
  });

  test("does not re-set expiry on subsequent requests within the window", async () => {
    const middleware = rateLimit({ bucket: "test", maxAttempts: 5, windowSeconds: 60 });
    mockRedisClient.incr.mockResolvedValue(3);

    const { req, res, next } = mockReqRes();
    await middleware(req, res, next);

    expect(mockRedisClient.expire).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalled();
  });

  test("blocks with 429 once the limit is exceeded", async () => {
    const middleware = rateLimit({ bucket: "test", maxAttempts: 5, windowSeconds: 60 });
    mockRedisClient.incr.mockResolvedValue(6);
    mockRedisClient.ttl.mockResolvedValue(42);

    const { req, res, next } = mockReqRes();
    await middleware(req, res, next);

    expect(res.status).toHaveBeenCalledWith(429);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({ error: "too_many_attempts", retryAfterSeconds: 42 })
    );
    expect(next).not.toHaveBeenCalled();
  });

  test("fails open (calls next) if Redis errors out", async () => {
    const middleware = rateLimit({ bucket: "test", maxAttempts: 5, windowSeconds: 60 });
    mockRedisClient.incr.mockRejectedValue(new Error("connection refused"));

    const { req, res, next } = mockReqRes();
    await middleware(req, res, next);

    expect(next).toHaveBeenCalled();
    expect(res.status).not.toHaveBeenCalled();
  });

  test("keys separate buckets independently for the same IP", async () => {
    const loginLimiter = rateLimit({ bucket: "login", maxAttempts: 5, windowSeconds: 60 });
    mockRedisClient.incr.mockResolvedValue(1);

    const { req, res, next } = mockReqRes();
    await loginLimiter(req, res, next);

    expect(mockRedisClient.incr).toHaveBeenCalledWith("ratelimit:login:1.2.3.4");
  });
});
