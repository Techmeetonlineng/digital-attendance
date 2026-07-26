process.env.JWT_SECRET = "test_secret_for_session_ownership_tests";

const mockPool = { query: jest.fn() };
jest.mock("../src/config/db", () => mockPool);
jest.mock("../src/services/qrService", () => ({
  issueToken: jest.fn().mockResolvedValue({ qrImageDataUrl: "data:image/png;base64,x", expiresAt: new Date(), ttlSeconds: 20 }),
}));

const express = require("express");
const jwt = require("jsonwebtoken");
const http = require("http");
const sessionRoutes = require("../src/routes/sessions");

function makeApp() {
  const app = express();
  app.use(express.json());
  app.use("/sessions", sessionRoutes);
  return app;
}

function tokenFor(sub, role = "instructor") {
  return jwt.sign({ sub, role, name: "Test", email: "t@x.com" }, process.env.JWT_SECRET, { expiresIn: "1h" });
}

function callApp(app, { method, path, token }) {
  return new Promise((resolve, reject) => {
    const server = app.listen(0, () => {
      const { port } = server.address();
      const req = http.request(
        { hostname: "localhost", port, path, method, headers: token ? { Authorization: `Bearer ${token}` } : {} },
        (res) => {
          let data = "";
          res.on("data", (c) => (data += c));
          res.on("end", () => {
            server.close();
            resolve({ status: res.statusCode, body: data ? JSON.parse(data) : null });
          });
        }
      );
      req.on("error", reject);
      req.end();
    });
  });
}

beforeEach(() => {
  jest.clearAllMocks();
});

// This is the regression test for the IDOR gap: GET /:id/attendance was
// missing the ownership check that its sibling routes (/qr, /end) already
// had, meaning any instructor could view any other instructor's roster
// (student names and emails) just by knowing a session UUID.
describe("GET /sessions/:id/attendance — ownership enforcement", () => {
  test("blocks an instructor from viewing a session they don't own", async () => {
    mockPool.query.mockResolvedValueOnce({ rows: [{ instructor_id: "instructor-A" }] });

    const app = makeApp();
    const res = await callApp(app, {
      method: "GET",
      path: "/sessions/session-1/attendance",
      token: tokenFor("instructor-B"), // different instructor
    });

    expect(res.status).toBe(403);
    expect(res.body.error).toBe("forbidden");
    // Only the ownership-check query should have run — never the roster query itself.
    expect(mockPool.query).toHaveBeenCalledTimes(1);
  });

  test("allows the owning instructor to view their own session's roster", async () => {
    mockPool.query
      .mockResolvedValueOnce({ rows: [{ instructor_id: "instructor-A" }] }) // ownership check
      .mockResolvedValueOnce({ rows: [] }); // roster query (empty is fine for this test)

    const app = makeApp();
    const res = await callApp(app, {
      method: "GET",
      path: "/sessions/session-1/attendance",
      token: tokenFor("instructor-A"),
    });

    expect(res.status).toBe(200);
    expect(mockPool.query).toHaveBeenCalledTimes(2);
  });

  test("allows an admin to view any instructor's session roster", async () => {
    mockPool.query
      .mockResolvedValueOnce({ rows: [{ instructor_id: "instructor-A" }] })
      .mockResolvedValueOnce({ rows: [] });

    const app = makeApp();
    const res = await callApp(app, {
      method: "GET",
      path: "/sessions/session-1/attendance",
      token: tokenFor("admin-1", "admin"),
    });

    expect(res.status).toBe(200);
  });

  test("returns 404 for a nonexistent session rather than leaking a 403", async () => {
    mockPool.query.mockResolvedValueOnce({ rows: [] });

    const app = makeApp();
    const res = await callApp(app, {
      method: "GET",
      path: "/sessions/nonexistent/attendance",
      token: tokenFor("instructor-B"),
    });

    expect(res.status).toBe(404);
    expect(res.body.error).toBe("session_not_found");
  });
});
