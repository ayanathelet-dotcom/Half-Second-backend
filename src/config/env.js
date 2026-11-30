// Reads and validates environment variables in one place.
// The rest of the code imports `config` and never touches process.env directly.
require("dotenv").config();

const e = process.env;
const num = (v, fallback) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};
const bool = (v) => String(v || "").toLowerCase() === "true";
// "https://site.com/ " and "https://site.com" must be treated as the same origin
const normalizeOrigin = (u) => u.trim().replace(/\/+$/, "");

const config = {
  nodeEnv: e.NODE_ENV || "development",
  isProd: e.NODE_ENV === "production",
  isTest: e.NODE_ENV === "test",
  port: num(e.PORT, 3000),
  mongoUri: e.MONGO_URI || "",

  jwtSecret: e.JWT_SECRET || "",
  sessionDays: num(e.SESSION_DAYS, 7),
  cookieSameSite: (e.COOKIE_SAMESITE || "lax").toLowerCase(),

  clientUrls: (e.CLIENT_URLS || "").split(",").map(normalizeOrigin).filter(Boolean),
  maxVideoMB: num(e.MAX_VIDEO_SIZE_MB, 100),

  cloudinary: {
    cloudName: e.CLOUDINARY_CLOUD_NAME || "",
    apiKey: e.CLOUDINARY_API_KEY || "",
    apiSecret: e.CLOUDINARY_API_SECRET || "",
    folder: (e.CLOUDINARY_FOLDER || "half-second/portfolio").replace(/^\/+|\/+$/g, ""),
    chunkMB: 6, // Cloudinary requires at least 5 MB per chunk
    // either the three variables above, or the single CLOUDINARY_URL that Cloudinary shows in its dashboard
    configured: !!(e.CLOUDINARY_URL || (e.CLOUDINARY_CLOUD_NAME && e.CLOUDINARY_API_KEY && e.CLOUDINARY_API_SECRET)),
  },

  smtp: {
    host: e.SMTP_HOST || "",
    port: num(e.SMTP_PORT, 587),
    secure: bool(e.SMTP_SECURE),
    user: e.SMTP_USER || "",
    pass: e.SMTP_PASS || "",
    from: e.MAIL_FROM || e.SMTP_USER || "",
    notifyTo: e.NOTIFY_EMAIL || "",
    confirmVisitor: bool(e.SEND_VISITOR_CONFIRMATION),
  },

  rateLimit: {
    login: num(e.LOGIN_RATE_LIMIT, 10), // failed logins per 15 minutes per IP
    enquiry: num(e.ENQUIRY_RATE_LIMIT, 5), // enquiries per hour per IP
    admin: num(e.ADMIN_RATE_LIMIT, 300), // admin requests per minute per IP
  },
};

// Called once when the server starts. Returns problems instead of crashing halfway through a request.
function validateEnv() {
  const errors = [];
  const warnings = [];

  if (!config.mongoUri) errors.push("MONGO_URI is missing.");

  if (!config.jwtSecret) errors.push("JWT_SECRET is missing.");
  else {
    if (config.jwtSecret.length < 32) (config.isProd ? errors : warnings).push("JWT_SECRET should be at least 32 characters.");
    if (/replace_with|change_this|your_secret/i.test(config.jwtSecret)) {
      (config.isProd ? errors : warnings).push("JWT_SECRET still looks like a placeholder. Generate a real one.");
    }
  }

  if (!["lax", "strict", "none"].includes(config.cookieSameSite)) errors.push('COOKIE_SAMESITE must be "lax", "strict" or "none".');
  if (config.cookieSameSite === "none" && !config.isProd) warnings.push("COOKIE_SAMESITE=none needs HTTPS, so login cookies may not work locally.");

  if (config.isProd && config.clientUrls.length === 0) errors.push("CLIENT_URLS is empty, so browsers will block your frontend.");

  if (!config.cloudinary.configured) {
    (config.isProd ? errors : warnings).push("Cloudinary is not configured (CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET). Video uploads will fail until you add them.");
  }

  if (config.smtp.host && !config.smtp.notifyTo) warnings.push("SMTP_HOST is set but NOTIFY_EMAIL is empty, so no enquiry alerts will be sent.");

  return { errors, warnings };
}

module.exports = { config, validateEnv };
