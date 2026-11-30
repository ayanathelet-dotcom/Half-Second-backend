const jwt = require("jsonwebtoken");
const AdminAuth = require("../models/adminAuth.model");
const AppError = require("../utils/AppError");
const asyncHandler = require("../utils/asyncHandler");
const { config } = require("../config/env");

// Protects every /admin route: verifies the login cookie and puts the admin on req.admin
const protect = asyncHandler(async (req, res, next) => {
  let token = req.cookies?.token;
  // allow "Authorization: Bearer <token>" too, handy for Postman
  if (!token && req.headers.authorization?.startsWith("Bearer ")) token = req.headers.authorization.split(" ")[1];
  if (!token) throw new AppError("Not authorized, please log in.", 401);

  let decoded;
  try {
    decoded = jwt.verify(token, config.jwtSecret);
  } catch {
    throw new AppError("Your session has expired, please log in again.", 401);
  }

  const admin = await AdminAuth.findById(decoded.id).select("-password");
  if (!admin) throw new AppError("This admin account no longer exists.", 401);

  // a password change invalidates tokens issued before it
  if (admin.passwordChangedAt && decoded.iat < Math.floor(admin.passwordChangedAt.getTime() / 1000)) {
    throw new AppError("Your password was changed, please log in again.", 401);
  }

  req.admin = admin;
  next();
});

module.exports = { protect };
