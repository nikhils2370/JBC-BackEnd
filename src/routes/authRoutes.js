const express = require("express");
const jwt = require("jsonwebtoken");
const User = require("../models/User");
const Counter = require("../models/Counter");
const { protect } = require("../middleware/auth");

const router = express.Router();

// Generate JWT Token
const generateToken = (id) => {
  return jwt.sign(
    { id },
    process.env.JWT_SECRET ||
      "jbc_super_secure_jwt_secret_token_key_2026_education",
    { expiresIn: "30d" },
  );
};

// ==========================================
// GENERATE UNIQUE STUDENT ID
// Format: JBC-2026-001
// ==========================================

const generateStudentId = async () => {
  const year = new Date().getFullYear();
  const counterId = `student-${year}`;

  // Find highest existing student ID
  const pattern = new RegExp(`^JBC-${year}-(\\d+)$`);

  const students = await User.find({
    role: "student",
    studentId: pattern,
  })
    .select("studentId")
    .lean();

  const maxExisting = students.reduce((max, student) => {
    const match = student.studentId.match(pattern);
    const number = match ? Number(match[1]) : 0;

    return Math.max(max, number);
  }, 0);

  // Synchronize counter with highest existing ID.
  // $max never decreases an existing counter.
  try {
    await Counter.updateOne(
      { _id: counterId },
      {
        $max: {
          seq: maxExisting,
        },
      },
      {
        upsert: true,
      },
    );
  } catch (error) {
    // Another request may create the counter simultaneously.
    if (error.code !== 11000) {
      throw error;
    }
  }

  // Atomic increment: each request receives a unique number.
  const counter = await Counter.findOneAndUpdate(
    { _id: counterId },
    {
      $inc: {
        seq: 1,
      },
    },
    {
      new: true,
      upsert: true,
      setDefaultsOnInsert: true,
    },
  );

  if (!counter) {
    throw new Error("Student ID generation failed");
  }

  const serialNumber = String(counter.seq).padStart(3, "0");

  return `JBC-${year}-${serialNumber}`;
};

// ==========================================
// STUDENT REGISTRATION
// ==========================================

router.post("/register", async (req, res) => {
  try {
    const { name, email, password, phone } = req.body;

    if (!name || !email || !password) {
      return res.status(400).json({
        success: false,
        message: "Please provide name, email, and password",
      });
    }

    const normalizedEmail = email.trim().toLowerCase();

    // Check existing email
    const existingUser = await User.findOne({
      email: normalizedEmail,
    });

    if (existingUser) {
      return res.status(400).json({
        success: false,
        message: "A student or user with this email already exists",
      });
    }

    // Generate permanent unique student ID
    const studentId = await generateStudentId();

    // Create student
    const user = await User.create({
      name: name.trim(),
      email: normalizedEmail,
      studentId,
      password,
      phone: phone || "",
      role: "student",
      quizAccessApproved: false,
      quizAccessStatus: "pending",
    });

    
// Send real-time notification to authenticated Admins
const io = req.app.get("io");

if (io) {
  io.to("admins").emit("newStudent", {
    message: "A new student has registered",
    student: {
      _id: user._id,
      name: user.name,
      email: user.email,
      studentId: user.studentId,
      phone: user.phone,
      quizAccessStatus: user.quizAccessStatus,
    },
    createdAt: user.createdAt,
  });
}


    // Generate token
    const token = generateToken(user._id);

    return res.status(201).json({
      success: true,
      message:
        "Registration successful! Your quiz access request has been submitted to Admin for approval.",
      token,
      user: {
        _id: user._id,
        name: user.name,
        email: user.email,
        studentId: user.studentId,
        role: user.role,
        quizAccessApproved: user.quizAccessApproved,
        quizAccessStatus: user.quizAccessStatus,
      },
    });
  } catch (error) {
    console.error("Register Error:", error);

    // Handle MongoDB duplicate key error
    if (error.code === 11000) {
      const duplicateField = Object.keys(error.keyPattern || {})[0];

      return res.status(409).json({
        success: false,
        message:
          duplicateField === "email"
            ? "This email is already registered."
            : "Duplicate Student ID detected. Please try registering again.",
      });
    }

    return res.status(500).json({
      success: false,
      message: error.message || "Registration failed",
    });
  }
});

// ==========================================
// STUDENT LOGIN
// ==========================================

router.post("/login", async (req, res) => {
  try {
    const { loginIdentifier, email, password } = req.body;

    const identifier = (loginIdentifier || email || "").trim();

    if (!identifier || !password) {
      return res.status(400).json({
        success: false,
        message: "Please enter your Email or Student ID, and Password",
      });
    }

    const user = await User.findOne({
      $or: [
        { email: identifier.toLowerCase() },
        { studentId: identifier.toUpperCase() },
      ],
    });

    if (!user) {
      return res.status(401).json({
        success: false,
        message:
          "Invalid credentials. User not found with given Email/Student ID.",
      });
    }

    const isMatch = await user.matchPassword(password);

    if (!isMatch) {
      return res.status(401).json({
        success: false,
        message: "Invalid password. Please check and try again.",
      });
    }

    const token = generateToken(user._id);

    return res.json({
      success: true,
      message: "Login successful!",
      token,
      user: {
        _id: user._id,
        name: user.name,
        email: user.email,
        studentId: user.studentId,
        phone: user.phone,
        role: user.role,
        quizAccessApproved: user.quizAccessApproved,
        quizAccessStatus: user.quizAccessStatus,
        approvedAt: user.approvedAt,
      },
    });
  } catch (error) {
    console.error("Login Error:", error);

    return res.status(500).json({
      success: false,
      message: error.message || "Login failed",
    });
  }
});

// ==========================================
// GET LOGGED-IN USER
// ==========================================

router.get("/me", protect, async (req, res) => {
  try {
    const user = await User.findById(req.user._id).select("-password");

    return res.json({
      success: true,
      user,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
});

module.exports = router;
