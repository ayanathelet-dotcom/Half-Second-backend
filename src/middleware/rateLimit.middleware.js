const rateLimit = require("express-rate-limit");
const { config } = require("../config/env");

const make = ({ windowMs, limit, message, skipSuccessfulRequests = false }) =>
  rateLimit({
    windowMs,
    limit,
    skipSuccessfulRequests,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    handler: (req, res) => res.status(429).json({ success: false, message }),
  });

// Only failed logins count, so a real admin is never locked out by their own successful logins
const loginLimiter = make({
  windowMs: 15 * 60 * 1000,
  limit: config.rateLimit.login,
  skipSuccessfulRequests: true,
  message: "Too many login attempts. Please try again in 15 minutes.",
});

const enquiryLimiter = make({
  windowMs: 60 * 60 * 1000,
  limit: config.rateLimit.enquiry,
  message: "You have sent several enquiries already. Please try again later or email us directly.",
});

const adminLimiter = make({
  windowMs: 60 * 1000,
  limit: config.rateLimit.admin,
  message: "Too many requests. Please slow down.",
});

module.exports = { loginLimiter, enquiryLimiter, adminLimiter };
