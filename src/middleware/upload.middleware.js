const multer = require("multer");
const os = require("os");
const path = require("path");
const { v4: uuidv4 } = require("uuid");
const AppError = require("../utils/AppError");
const { config } = require("../config/env");

// The file is written to the OS temp folder, sent to Cloudinary, then deleted by the controller
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, os.tmpdir()),
  filename: (req, file, cb) => cb(null, `hs-${uuidv4()}${path.extname(file.originalname).toLowerCase()}`),
});

const fileFilter = (req, file, cb) => {
  if (file.mimetype.startsWith("video/")) return cb(null, true);
  cb(new AppError("Only video files are allowed.", 400));
};

const uploader = multer({
  storage,
  fileFilter,
  limits: { fileSize: config.maxVideoMB * 1024 * 1024, files: 1 },
});

// usage in a route: singleVideo  (the form field must be named "video")
const singleVideo = uploader.single("video");

module.exports = { singleVideo };
