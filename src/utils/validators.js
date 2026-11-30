const AppError = require("./AppError");

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

// Returns a trimmed string. Throws a 400 with a readable message if it is missing, not text, too short or too long.
function text(value, field, { min = 1, max = 200, required = true } = {}) {
  if (value === undefined || value === null || value === "") {
    if (required) throw new AppError(`${field} is required.`, 400);
    return undefined;
  }
  if (typeof value !== "string") throw new AppError(`${field} must be text.`, 400);
  const t = value.trim();
  if (t.length === 0 && required) throw new AppError(`${field} is required.`, 400);
  if (t.length < min) throw new AppError(`${field} must be at least ${min} characters.`, 400);
  if (t.length > max) throw new AppError(`${field} must be at most ${max} characters.`, 400);
  return t;
}

function email(value, field = "Email") {
  const t = text(value, field, { max: 254 });
  if (!EMAIL.test(t)) throw new AppError("Please enter a valid email address.", 400);
  return t.toLowerCase();
}

// Accepts "2026-12-31" or a full ISO date. Rejects dates in the past (compared in UTC) or more than 2 years ahead.
function futureDate(value, field = "Preferred date") {
  if (!value) throw new AppError(`${field} is required.`, 400);
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) throw new AppError(`${field} is not a valid date.`, 400);
  const startOfToday = new Date();
  startOfToday.setUTCHours(0, 0, 0, 0);
  if (d < startOfToday) throw new AppError(`${field} must be today or later.`, 400);
  const limit = new Date(startOfToday);
  limit.setUTCFullYear(limit.getUTCFullYear() + 2);
  if (d > limit) throw new AppError(`${field} is too far in the future.`, 400);
  return d;
}

function oneOf(value, field, allowed) {
  if (!allowed.includes(value)) throw new AppError(`${field} must be one of: ${allowed.join(", ")}.`, 400);
  return value;
}

module.exports = { text, email, futureDate, oneOf };
