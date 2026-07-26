require("dotenv").config();
const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const path = require("path");
const pool = require("./config/db");
const { getRedis } = require("./config/redis");

const authRoutes = require("./routes/auth");
const sessionRoutes = require("./routes/sessions");
const attendanceRoutes = require("./routes/attendance");
const courseRoutes = require("./routes/courses");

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
        scriptSrc: ["'self'", "'unsafe-inline'", "https://cdnjs.cloudflare.com"],
        styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
        fontSrc: ["'self'", "https://fonts.gstatic.com"],
        imgSrc: ["'self'", "data:"], // data: needed for the generated QR code images
        connectSrc: ["'self'"],
      },
    },
  })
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

app.use((req, res) => res.status(404).json({ error: "not_found" }));

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: "internal_error" });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Attendance system API listening on port ${PORT}`);
});
