const mockRedisClient = { set: jest.fn(), get: jest.fn() };

jest.mock("../src/config/db", () => ({ query: jest.fn().mockResolvedValue({ rows: [] }) }));
jest.mock("../src/config/redis", () => ({ getRedis: jest.fn().mockResolvedValue(mockRedisClient) }));
jest.mock("../src/services/qrService", () => ({
  verifyToken: jest.fn(),
  markConsumed: jest.fn(),
}));

const qrService = require("../src/services/qrService");
const { validateCheckin } = require("../src/services/validationService");

const session = {
  id: "session-1",
  geo_lat: 6.5244,
  geo_lng: 3.3792,
  geo_radius_m: 60,
};

const baseArgs = {
  token: "some.jwt.token",
  studentId: "student-1",
  geo: { lat: 6.5244, lng: 3.3792, accuracy: 10 },
  fingerprint: "fp-hash-1",
  session,
};

beforeEach(() => {
  jest.clearAllMocks();
  // Happy-path defaults; individual tests override to hit each check.
  qrService.verifyToken.mockResolvedValue({ valid: true, sessionId: session.id, jti: "jti-1" });
  qrService.markConsumed.mockResolvedValue(true);
  mockRedisClient.get.mockResolvedValue(null); // no prior fingerprint use
  mockRedisClient.set.mockResolvedValue("OK");
});

describe("Check 1: token validity", () => {
  test("rejects an expired token before doing anything else", async () => {
    qrService.verifyToken.mockResolvedValue({ valid: false, reason: "expired" });
    const result = await validateCheckin(baseArgs);
    expect(result.status).toBe("rejected");
    expect(result.reason).toBe("qr_token_expired");
    expect(qrService.markConsumed).not.toHaveBeenCalled();
  });

  test("rejects a token issued for a different session", async () => {
    qrService.verifyToken.mockResolvedValue({ valid: true, sessionId: "other-session", jti: "jti-1" });
    const result = await validateCheckin(baseArgs);
    expect(result.status).toBe("rejected");
    expect(result.reason).toBe("token_session_mismatch");
  });
});

describe("Check 2: single use per student", () => {
  test("rejects a token already consumed by this student", async () => {
    qrService.markConsumed.mockResolvedValue(false);
    const result = await validateCheckin(baseArgs);
    expect(result.status).toBe("rejected");
    expect(result.reason).toBe("token_already_used");
  });
});

describe("Check 3: geolocation radius", () => {
  test("rejects a check-in with no geolocation at all", async () => {
    const result = await validateCheckin({ ...baseArgs, geo: null });
    expect(result.status).toBe("rejected");
    expect(result.reason).toBe("geolocation_missing");
  });

  test("rejects a point outside the session radius", async () => {
    const result = await validateCheckin({ ...baseArgs, geo: { lat: 6.6, lng: 3.3792, accuracy: 5 } });
    expect(result.status).toBe("rejected");
    expect(result.reason).toBe("out_of_range");
  });

  test("flags (does not reject) a passing point with low GPS accuracy", async () => {
    const result = await validateCheckin({
      ...baseArgs,
      geo: { lat: 6.5244, lng: 3.3792, accuracy: 75 },
    });
    expect(result.status).toBe("flagged");
    expect(result.reason).toBe("low_geolocation_accuracy");
  });
});

describe("Check 4: device fingerprint reuse", () => {
  test("rejects a check-in with no fingerprint", async () => {
    const result = await validateCheckin({ ...baseArgs, fingerprint: null });
    expect(result.status).toBe("rejected");
    expect(result.reason).toBe("fingerprint_missing");
  });

  test("rejects when the same device already checked in a different student", async () => {
    mockRedisClient.get.mockResolvedValue("some-other-student");
    const result = await validateCheckin(baseArgs);
    expect(result.status).toBe("rejected");
    expect(result.reason).toBe("device_already_used_by_another_student");
  });

  test("allows the same student to re-scan on the same device (idempotent for that student)", async () => {
    mockRedisClient.get.mockResolvedValue("student-1"); // same student as baseArgs
    const result = await validateCheckin(baseArgs);
    expect(result.status).toBe("present");
  });
});

describe("happy path", () => {
  test("passes all four checks and returns status present", async () => {
    const result = await validateCheckin(baseArgs);
    expect(result.status).toBe("present");
    expect(result.reason).toBeNull();
    expect(mockRedisClient.set).toHaveBeenCalledWith(
      `session:${session.id}:fingerprint:fp-hash-1`,
      "student-1",
      expect.any(Object)
    );
  });
});
