require("dotenv").config();

const express = require("express");
const http = require("http");
const cors = require("cors");
const { Server } = require("socket.io");
const jwt = require("jsonwebtoken");
const User = require("./models/User");

const connectDB = require("./config/db");

// Routes
const authRoutes = require("./routes/authRoutes");
const heroRoutes = require("./routes/heroRoutes");
const courseRoutes = require("./routes/courseRoutes");
const studentRoutes = require("./routes/studentRoutes");
const quizRoutes = require("./routes/quizRoutes");
const resultRoutes = require("./routes/resultRoutes");

const app = express();

// Trust Render proxy
app.set("trust proxy", 1);

// CORS configuration
const allowedOrigins = [
  process.env.FRONTEND_URL,
  process.env.FRONTEND_URL_PREVIEW,
  "http://localhost:3000",
].filter(Boolean);

const corsOptions = {
  origin: (origin, callback) => {
    if (!origin || allowedOrigins.includes(origin)) {
      return callback(null, true);
    }

    console.error("Blocked CORS origin:", origin);
    return callback(new Error("Origin not allowed by CORS"));
  },
  credentials: true,
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization"],
};

// Express CORS
app.use(cors(corsOptions));

// Body parsers
app.use(express.json({ limit: "15mb" }));
app.use(express.urlencoded({ extended: true, limit: "15mb" }));

// ==========================================
// SOCKET.IO SETUP
// ==========================================

// Create HTTP server
const server = http.createServer(app);

// Initialize Socket.IO
const io = new Server(server, {
  cors: {
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.includes(origin)) {
        return callback(null, true);
      }

      console.error("Blocked Socket.IO origin:", origin);
      return callback(new Error("Origin not allowed"));
    },
    credentials: true,
    methods: ["GET", "POST"],
  },
});

// Make Socket.IO available in all API routes

app.set("io", io);

// Socket.IO JWT Authentication
io.use(async (socket, next) => {
  try {
    const token = socket.handshake.auth?.token;

    if (!token) {
      return next(new Error("Authentication required"));
    }

    const decoded = jwt.verify(
      token,
      process.env.JWT_SECRET ||
      "jbc_super_secure_jwt_secret_token_key_2026_education"
    );

    const user = await User.findById(decoded.id).select("-password");

    if (!user) {
      return next(new Error("User not found"));
    }

    if (user.role !== "admin") {
      return next(new Error("Admin access required"));
    }

    socket.user = user;
    next();
  } catch (error) {
    console.error("Socket authentication error:", error.message);
    next(new Error("Invalid or expired token"));
  }
});

// Authenticated Admin Connection
io.on("connection", (socket) => {
  console.log("Admin Socket Connected:", socket.id);

  socket.join("admins");

  socket.on("disconnect", (reason) => {
    console.log("Admin Socket Disconnected:", socket.id, reason);
  });
});


// ==========================================
// HEALTH CHECK
// ==========================================

app.get("/api/health", (req, res) => {
  res.status(200).json({
    success: true,
    status: "ok",
    service: "JBC Education Full-Stack API",
    socketIO: "enabled",
    time: new Date().toISOString(),
  });
});

// ==========================================
// API ROUTES
// ==========================================

app.use("/api/auth", authRoutes);
app.use("/api/hero", heroRoutes);
app.use("/api/courses", courseRoutes);
app.use("/api/students", studentRoutes);
app.use("/api/quizzes", quizRoutes);
app.use("/api/results", resultRoutes);

// Handle unknown API routes
app.use("/api", (req, res) => {
  res.status(404).json({
    success: false,
    message: `Route not found: ${req.method} ${req.originalUrl}`,
  });
});

// ==========================================
// ERROR HANDLER
// ==========================================

app.use((err, req, res, next) => {
  if (res.headersSent) {
    return next(err);
  }

  console.error("Express Error:", err.message);

  const isCorsError = err.message === "Origin not allowed by CORS";

  const statusCode = isCorsError
    ? 403
    : err.status && err.status < 500
      ? err.status
      : 500;

  res.status(statusCode).json({
    success: false,
    message: isCorsError
      ? "Origin not allowed"
      : statusCode < 500
        ? err.message
        : "Internal Server Error",
  });
});

// ==========================================
// START SERVER
// ==========================================

async function startServer() {
  try {
    await connectDB();

    const PORT = Number(process.env.PORT) || 5000;
    const HOST = "0.0.0.0";

    server.listen(PORT, HOST, () => {
      console.log(`JBC Backend running on ${HOST}:${PORT}`);
      console.log("Socket.IO server enabled");
      console.log("Health check: /api/health");
      console.log(`Environment: ${process.env.NODE_ENV || "development"}`);
    });

    server.on("error", (error) => {
      console.error("HTTP server error:", error);
      process.exit(1);
    });
  } catch (error) {
    console.error("Failed to start server:", error);
    process.exit(1);
  }
}

startServer();
