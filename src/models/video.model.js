const mongoose = require("mongoose");
const { VIDEO_STATUSES } = require("../utils/constants");

const videoSchema = new mongoose.Schema(
  {
    name: { type: String, required: [true, "Video name is required"], trim: true, maxlength: 120 },
    description: { type: String, trim: true, maxlength: 2000, default: "" },
    video: {
      url: { type: String, required: true }, // the file the website plays
      thumbnailUrl: { type: String }, // poster image (Cloudinary creates it in the background)
      publicId: { type: String }, // Cloudinary id, needed to delete the file later
      provider: { type: String, enum: ["cloudinary", "imagekit"] }, // set by the server; old records have none
      fileId: { type: String }, // legacy: ImageKit id of videos uploaded before the move to Cloudinary
      legacyUrl: { type: String }, // original ImageKit URL, kept after migration in case you need to roll back
      bytes: { type: Number },
      duration: { type: Number }, // seconds
      format: { type: String },
    },
    // draft = visible only in the dashboard, published = also visible on the website
    status: { type: String, enum: VIDEO_STATUSES, default: "published" },
  },
  { timestamps: true }
);

videoSchema.index({ status: 1, createdAt: -1 });

module.exports = mongoose.model("Video", videoSchema);
