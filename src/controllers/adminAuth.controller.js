const jwt = require("jsonwebtoken");
const bcrypt = require("bcryptjs");
const AdminAuth = require("../models/adminAuth.model");
const AppError = require("../utils/AppError");
const asyncHandler = require("../utils/asyncHandler");
const { config } = require("../config/env");

// Used so a wrong email takes as long to reject as a wrong password (stops attackers guessing which emails exist)
const DUMMY_HASH = bcrypt.hashSync("not-a-real-password", 10);

const cookieOptions = () => ({
  httpOnly: true, // browser JavaScript cannot read it, which protects against XSS
  secure: config.isProd || config.cookieSameSite === "none",
  sameSite: config.cookieSameSite,
  maxAge: config.sessionDays * 24 * 60 * 60 * 1000,
});

const signToken = (admin) => jwt.sign({ id: admin._id }, config.jwtSecret, { expiresIn: `${config.sessionDays}d` });
const publicAdmin = (a) => ({ id: a._id, name: a.name, email: a.email });

// POST /api/admin/auth/login
const login = asyncHandler(async (req, res) => {
  const { email, password } = req.body || {};
  if (typeof email !== "string" || typeof password !== "string" || !email.trim() || !password) {
    throw new AppError("Email and password are required.", 400);
  }

  const admin = await AdminAuth.findOne({ email: email.toLowerCase().trim() }).select("+password");
  const valid = admin ? await admin.comparePassword(password) : (await bcrypt.compare(password, DUMMY_HASH), false);
  if (!valid) throw new AppError("Invalid email or password.", 401);

  res.cookie("token", signToken(admin), cookieOptions());
  res.json({ success: true, message: "Logged in", admin: publicAdmin(admin) });
});

// POST /api/admin/auth/logout
const logout = asyncHandler(async (req, res) => {
  const { maxAge, ...options } = cookieOptions(); // clearing needs the same options, without maxAge
  res.clearCookie("token", options);
  res.json({ success: true, message: "Logged out" });
});

// GET /api/admin/auth/me  (the dashboard calls this on every page load to restore your session)
const getMe = asyncHandler(async (req, res) => {
  res.json({ success: true, admin: publicAdmin(req.admin) });
});

// PATCH /api/admin/auth/password  { currentPassword, newPassword }
const changePassword = asyncHandler(async (req, res) => {
  const { currentPassword, newPassword } = req.body || {};
  if (typeof currentPassword !== "string" || typeof newPassword !== "string" || !currentPassword || !newPassword) {
    throw new AppError("Current password and new password are required.", 400);
  }
  if (newPassword.length < 8) throw new AppError("The new password must be at least 8 characters.", 400);
  if (newPassword.length > 72) throw new AppError("The new password must be at most 72 characters.", 400); // bcrypt limit
  if (newPassword === currentPassword) throw new AppError("The new password must be different from the current one.", 400);

  const admin = await AdminAuth.findById(req.admin._id).select("+password");
  if (!(await admin.comparePassword(currentPassword))) throw new AppError("The current password is incorrect.", 401);

  admin.password = newPassword; // hashed by the model before saving
  await admin.save();

  // every older session is now invalid; give this browser a fresh one so you stay logged in
  res.cookie("token", signToken(admin), cookieOptions());
  res.json({ success: true, message: "Password changed" });
});

module.exports = { login, logout, getMe, changePassword };
