const mockPool = { query: jest.fn() };
jest.mock("../src/config/db", () => mockPool);

process.env.JWT_SECRET = "test_secret_for_admin_tests";

const express = require("express");
const jwt = require("jsonwebtoken");
const request = require("http");
const adminRoutes = require("../src/routes/admin");

function makeApp() {
  const app = express();
  app.use(express.json());
  app.use("/admin", adminRoutes);
  return app;
}

function adminToken(userId = "admin-1") {
  return jwt.sign({ sub: userId, role: "admin", name: "Test Admin" }, process.env.JWT_SECRET, {
    expiresIn: "1h",
  });
}

/** Minimal fetch-free HTTP call against a locally-listening test server,
 *  since supertest isn't in the dependency list and we want to exercise
 *  the actual Express middleware chain, not just the handler function. */
function callApp(app, { method, path, token, body }) {
  return new Promise((resolve, reject) => {
    const server = app.listen(0, () => {
      const { port } = server.address();
      const payload = body ? JSON.stringify(body) : null;
      const req = request.request(
        {
          hostname: "localhost",
          port,
          path,
          method,
          headers: {
            "Content-Type": "application/json",
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
            ...(payload ? { "Content-Length": Buffer.byteLength(payload) } : {}),
          },
        },
        (res) => {
          let data = "";
          res.on("data", (chunk) => (data += chunk));
          res.on("end", () => {
            server.close();
            resolve({ status: res.statusCode, body: data ? JSON.parse(data) : null });
          });
        }
      );
      req.on("error", reject);
      if (payload) req.write(payload);
      req.end();
    });
  });
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe("PATCH /admin/users/:id/role", () => {
  test("rejects an invalid role", async () => {
    const app = makeApp();
    const res = await callApp(app, {
      method: "PATCH",
      path: "/admin/users/other-user/role",
      token: adminToken("admin-1"),
      body: { role: "superuser" },
    });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("invalid_role");
  });

  test("blocks an admin from modifying their own role", async () => {
    const app = makeApp();
    const res = await callApp(app, {
      method: "PATCH",
      path: "/admin/users/admin-1/role", // same id as the token's sub
      token: adminToken("admin-1"),
      body: { role: "student" },
    });
    expect(res.status).toBe(422);
    expect(res.body.error).toBe("cannot_modify_own_role");
    expect(mockPool.query).not.toHaveBeenCalled();
  });

  test("allows changing a different user's role", async () => {
    mockPool.query.mockResolvedValue({
      rows: [{ id: "other-user", name: "Bob", email: "bob@x.com", role: "instructor" }],
    });
    const app = makeApp();
    const res = await callApp(app, {
      method: "PATCH",
      path: "/admin/users/other-user/role",
      token: adminToken("admin-1"),
      body: { role: "instructor" },
    });
    expect(res.status).toBe(200);
    expect(res.body.user.role).toBe("instructor");
  });
});

describe("DELETE /admin/users/:id", () => {
  test("blocks an admin from deleting their own account", async () => {
    const app = makeApp();
    const res = await callApp(app, {
      method: "DELETE",
      path: "/admin/users/admin-1",
      token: adminToken("admin-1"),
    });
    expect(res.status).toBe(422);
    expect(res.body.error).toBe("cannot_delete_own_account");
    expect(mockPool.query).not.toHaveBeenCalled();
  });

  test("allows deleting a different user", async () => {
    mockPool.query.mockResolvedValue({ rows: [{ id: "other-user" }] });
    const app = makeApp();
    const res = await callApp(app, {
      method: "DELETE",
      path: "/admin/users/other-user",
      token: adminToken("admin-1"),
    });
    expect(res.status).toBe(204);
  });
});

describe("PATCH /admin/users/:id/deactivate", () => {
  test("blocks an admin from deactivating their own account", async () => {
    const app = makeApp();
    const res = await callApp(app, {
      method: "PATCH",
      path: "/admin/users/admin-1/deactivate",
      token: adminToken("admin-1"),
    });
    expect(res.status).toBe(422);
    expect(res.body.error).toBe("cannot_deactivate_own_account");
    expect(mockPool.query).not.toHaveBeenCalled();
  });

  test("allows deactivating a different user, preserving their record instead of deleting it", async () => {
    mockPool.query.mockResolvedValue({
      rows: [{ id: "other-user", name: "Bob", email: "bob@x.com", role: "student", is_active: false }],
    });
    const app = makeApp();
    const res = await callApp(app, {
      method: "PATCH",
      path: "/admin/users/other-user/deactivate",
      token: adminToken("admin-1"),
    });
    expect(res.status).toBe(200);
    expect(res.body.user.is_active).toBe(false);
    // Confirms this is an UPDATE, not the DELETE used by the hard-delete route.
    expect(mockPool.query.mock.calls[0][0]).toMatch(/UPDATE users SET is_active = false/);
  });
});

describe("PATCH /admin/users/:id/reactivate", () => {
  test("reactivates a deactivated user", async () => {
    mockPool.query.mockResolvedValue({
      rows: [{ id: "other-user", name: "Bob", email: "bob@x.com", role: "student", is_active: true }],
    });
    const app = makeApp();
    const res = await callApp(app, {
      method: "PATCH",
      path: "/admin/users/other-user/reactivate",
      token: adminToken("admin-1"),
    });
    expect(res.status).toBe(200);
    expect(res.body.user.is_active).toBe(true);
  });
});

describe("access control", () => {
  test("rejects requests with no token", async () => {
    const app = makeApp();
    const res = await callApp(app, { method: "GET", path: "/admin/users" });
    expect(res.status).toBe(401);
  });

  test("rejects a non-admin token", async () => {
    const studentToken = jwt.sign({ sub: "s1", role: "student" }, process.env.JWT_SECRET, {
      expiresIn: "1h",
    });
    const app = makeApp();
    const res = await callApp(app, { method: "GET", path: "/admin/users", token: studentToken });
    expect(res.status).toBe(403);
  });
});

describe("GET /admin/users role filter", () => {
  test("rejects an invalid role filter", async () => {
    const app = makeApp();
    const res = await callApp(app, {
      method: "GET",
      path: "/admin/users?role=superuser",
      token: adminToken(),
    });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("invalid_role_filter");
  });
});
