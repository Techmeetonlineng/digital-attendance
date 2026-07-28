require("dotenv").config();
const express = require("express");
// Must be required immediately after express, and before any route
// modules (each of which calls express.Router()) — this patches
// Express's routing layer so a rejected promise inside an async route
// handler is routed to the error-handling middleware below instead of
// hanging silently as an unhandled rejection. Express 4 does not do
// this on its own; that's a real, systemic gap this closes for every
// route in the app at once, not just the one that surfaced it.
require("express-async-errors");
const cors = require("cors");
const helmet = require("helmet");
const path = require("path");
const pool = require("./config/db");
const { getRedis } = require("./config/redis");

const authRoutes = require("./routes/auth");
const sessionRoutes = require("./routes/sessions");
const attendanceRoutes = require("./routes/attendance");
const courseRoutes = require("./routes/courses");
const adminRoutes = require("./routes/admin");

const app = express();

// The frontend is plain inline-script HTML served from the same origin
// (no build step, no nonces), plus two specific external resources —
// Google Fonts and the jsQR CDN script used on the scan page. The CSP
// is scoped to exactly those rather than left at helmet's strict
// same-origin default (which would silently break both).
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: [
          "'self'",
          "'unsafe-inline'",
          "https://cdnjs.cloudflare.com",
        ],
        styleSrc: [
          "'self'",
          "'unsafe-inline'",
          "https://fonts.googleapis.com",
          "https://cdn.jsdelivr.net",
        ],
        fontSrc: [
          "'self'",
          "https://fonts.gstatic.com",
          "https://cdn.jsdelivr.net",
        ],
        imgSrc: ["'self'", "data:"], // data: needed for the generated QR code images
        connectSrc: ["'self'"],
      },
    },
  }),
);

// In production, set ALLOWED_ORIGIN to your actual frontend origin
// rather than leaving this wide open. Defaults to permissive for local
// dev, where the frontend and API share an origin anyway.
const allowedOrigin = process.env.ALLOWED_ORIGIN;
app.use(cors(allowedOrigin ? { origin: allowedOrigin } : {}));

app.use(express.json());
app.use(express.static(path.join(__dirname, "..", "public")));

// Reports actual connectivity rather than just "the process is running" —
// this is what the Docker healthcheck (or a load balancer) should hit.
app.get("/health", async (req, res) => {
  const status = { status: "ok", postgres: "unknown", redis: "unknown" };
  try {
    await pool.query("SELECT 1");
    status.postgres = "ok";
  } catch (err) {
    status.postgres = "unreachable";
    status.status = "degraded";
  }
  try {
    const redis = await getRedis();
    await redis.ping();
    status.redis = "ok";
  } catch (err) {
    status.redis = "unreachable";
    status.status = "degraded";
  }
  res.status(status.status === "ok" ? 200 : 503).json(status);
});

app.use("/auth", authRoutes);
app.use("/sessions", sessionRoutes);
app.use("/attendance", attendanceRoutes);
app.use("/courses", courseRoutes);
app.use("/admin", adminRoutes);

app.use((req, res) => res.status(404).json({ error: "not_found" }));

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: "internal_error" });
});

// Fail fast on misconfiguration rather than starting up and producing
// confusing errors later (or, worse, running with an insecure default).
function validateEnv() {
  const problems = [];
  if (!process.env.JWT_SECRET) {
    problems.push("JWT_SECRET is not set.");
  } else if (
    process.env.NODE_ENV === "production" &&
    /change_this|dev_only|placeholder/i.test(process.env.JWT_SECRET)
  ) {
    problems.push(
      "JWT_SECRET looks like a placeholder value — set a real secret before running in production.",
    );
  }
  if (!process.env.DATABASE_URL) problems.push("DATABASE_URL is not set.");
  if (!process.env.REDIS_URL) problems.push("REDIS_URL is not set.");

  if (problems.length > 0) {
    console.error("Refusing to start — configuration problems:");
    problems.forEach((p) => console.error(`  - ${p}`));
    process.exit(1);
  }
}
validateEnv();

const PORT = process.env.PORT || 3000;
const server = app.listen(PORT, () => {
  console.log(`Attendance system API listening on port ${PORT}`);
});

// Docker/orchestrators send SIGTERM on shutdown; Ctrl+C sends SIGINT.
// Close the HTTP server first (stop accepting new work), then release
// the Postgres pool and Redis connection, so a redeploy or restart
// doesn't leave dangling connections behind.
async function shutdown(signal) {
  console.log(`${signal} received, shutting down gracefully…`);
  server.close(async () => {
    try {
      await pool.end();
    } catch (err) {
      console.error("Error closing Postgres pool:", err.message);
    }
    try {
      const redis = await getRedis();
      await redis.quit();
    } catch (err) {
      console.error("Error closing Redis connection:", err.message);
    }
    process.exit(0);
  });
  // Don't hang forever if something's stuck closing.
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
