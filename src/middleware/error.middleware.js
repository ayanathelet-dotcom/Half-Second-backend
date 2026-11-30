const AppError = require("../utils/AppError");
const { config } = require("../config/env");

const notFound = (req, res, next) => next(new AppError(`Route not found: ${req.method} ${req.originalUrl}`, 404));

// Last stop for every error: turns it into { success:false, message } with the right status code
// eslint-disable-next-line no-unused-vars
const errorHandler = (err, req, res, next) => {
  let status = err.statusCode || 500;
  let message = err.isOperational ? err.message : err.message || "Server error";

  if (err.name === "ValidationError") {
    status = 400;
    message = Object.values(err.errors).map((e) => e.message).join(", ");
  } else if (err.name === "CastError") {
    status = 400;
    message = "Invalid ID.";
  } else if (err.code === 11000) {
    status = 409;
    message = "That value is already in use.";
  } else if (err.name === "MulterError") {
    status = err.code === "LIMIT_FILE_SIZE" ? 413 : 400;
    message =
      err.code === "LIMIT_FILE_SIZE"
        ? `The video is too large. The limit is ${config.maxVideoMB} MB.`
        : err.code === "LIMIT_UNEXPECTED_FILE"
        ? 'Send the video in a form field named "video".'
        : err.message;
  } else if (err.type === "entity.parse.failed") {
    status = 400;
    message = "The request body is not valid JSON.";
  } else if (err.type === "entity.too.large") {
    status = 413;
    message = "The request is too large.";
  }

  if (status >= 500) {
    console.error(err);
    if (config.isProd) message = "Something went wrong. Please try again.";
  }

  res.status(status).json({ success: false, message });
};

module.exports = { notFound, errorHandler };
