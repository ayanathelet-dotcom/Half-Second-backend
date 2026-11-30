const fs = require("fs/promises");
const mongoose = require("mongoose");
const { v4: uuidv4 } = require("uuid");
const Video = require("../models/video.model");
const cloudinaryService = require("../services/cloudinary.service");
const AppError = require("../utils/AppError");
const asyncHandler = require("../utils/asyncHandler");
const { getPagination, paginationMeta } = require("../utils/pagination");
const { escapeRegex } = require("../utils/text");
const { text, oneOf } = require("../utils/validators");
const { VIDEO_STATUSES } = require("../utils/constants");

const assertValidId = (id) => {
  if (!mongoose.isValidObjectId(id)) throw new AppError("Invalid video ID.", 400);
};

// what visitors are allowed to see
const PUBLIC_FIELDS = "name description video.url video.thumbnailUrl createdAt";

/* ======================= PUBLIC (website) ======================= */

// GET /api/videos
const getPublicVideos = asyncHandler(async (req, res) => {
  const pg = getPagination(req.query, 12, 50);
  const filter = { status: "published" };
  const [videos, total] = await Promise.all([
    Video.find(filter).select(PUBLIC_FIELDS).sort({ createdAt: -1 }).skip(pg.skip).limit(pg.limit).lean(),
    Video.countDocuments(filter),
  ]);
  // browsers must check with us every time (no stale copies), so publishing or unpublishing shows up immediately.
  // Express adds an ETag, so when nothing changed the answer is a tiny "304 Not Modified" instead of the full list.
  res.set("Cache-Control", "no-cache");
  res.json({ success: true, data: videos, pagination: paginationMeta(pg, total) });
});

// GET /api/videos/:id
const getPublicVideoById = asyncHandler(async (req, res) => {
  assertValidId(req.params.id);
  const video = await Video.findOne({ _id: req.params.id, status: "published" }).select(PUBLIC_FIELDS).lean();
  if (!video) throw new AppError("Video not found.", 404);
  res.json({ success: true, data: video });
});

/* ======================= ADMIN (dashboard) ======================= */

// GET /api/admin/videos?status=&search=&page=&limit=
const getAdminVideos = asyncHandler(async (req, res) => {
  const pg = getPagination(req.query, 20, 100);
  const filter = {};
  if (VIDEO_STATUSES.includes(req.query.status)) filter.status = req.query.status;
  if (typeof req.query.search === "string" && req.query.search.trim()) {
    filter.name = { $regex: escapeRegex(req.query.search.trim()), $options: "i" };
  }
  const [videos, total] = await Promise.all([
    Video.find(filter).sort({ createdAt: -1 }).skip(pg.skip).limit(pg.limit).lean(),
    Video.countDocuments(filter),
  ]);
  res.json({ success: true, data: videos, pagination: paginationMeta(pg, total) });
});

// GET /api/admin/videos/stats -> { total, published, draft }
const getVideoStats = asyncHandler(async (req, res) => {
  const grouped = await Video.aggregate([{ $group: { _id: "$status", count: { $sum: 1 } } }]);
  const stats = { total: 0, published: 0, draft: 0 };
  grouped.forEach((g) => {
    if (g._id in stats) stats[g._id] = g.count;
    stats.total += g.count;
  });
  res.json({ success: true, data: stats });
});

// GET /api/admin/videos/:id
const getAdminVideoById = asyncHandler(async (req, res) => {
  assertValidId(req.params.id);
  const video = await Video.findById(req.params.id).lean();
  if (!video) throw new AppError("Video not found.", 404);
  res.json({ success: true, data: video });
});

// POST /api/admin/videos  (multipart/form-data: name, description, status, video)
const uploadVideo = asyncHandler(async (req, res) => {
  const file = req.file;
  try {
    if (!file) throw new AppError('A video file is required (form field name: "video").', 400);

    // validate everything BEFORE the slow upload, so a typo never wastes a 100 MB transfer
    const name = text(req.body.name, "Video name", { max: 120 });
    const description = text(req.body.description, "Description", { max: 2000, required: false }) || "";
    const status = req.body.status ? oneOf(req.body.status, "Status", VIDEO_STATUSES) : "published";

    const uploaded = await cloudinaryService.uploadVideo(file.path, { publicId: uuidv4() });

    let doc;
    try {
      doc = await Video.create({
        name,
        description,
        status,
        video: {
          url: uploaded.url,
          thumbnailUrl: uploaded.thumbnailUrl,
          publicId: uploaded.publicId,
          provider: "cloudinary",
          bytes: uploaded.bytes,
          duration: uploaded.duration,
          format: uploaded.format,
        },
      });
    } catch (err) {
      // the database save failed, so remove the file from Cloudinary instead of leaving an orphan
      await cloudinaryService.deleteVideo(uploaded.publicId).catch(() => {});
      throw err;
    }

    res.status(201).json({ success: true, data: doc });
  } finally {
    if (file) await fs.unlink(file.path).catch(() => {}); // always remove the temp file
  }
});

// PATCH /api/admin/videos/:id  (name, description, status)
const updateVideo = asyncHandler(async (req, res) => {
  assertValidId(req.params.id);
  const body = req.body || {};
  const updates = {};
  if (body.name !== undefined) updates.name = text(body.name, "Video name", { max: 120 });
  if (body.description !== undefined) updates.description = text(body.description, "Description", { max: 2000, required: false }) || "";
  if (body.status !== undefined) updates.status = oneOf(body.status, "Status", VIDEO_STATUSES);
  if (Object.keys(updates).length === 0) throw new AppError("Nothing to update.", 400);

  const video = await Video.findByIdAndUpdate(req.params.id, updates, { new: true, runValidators: true });
  if (!video) throw new AppError("Video not found.", 404);
  res.json({ success: true, data: video });
});

// DELETE /api/admin/videos/:id -> removes the file from Cloudinary AND the database record
const deleteVideo = asyncHandler(async (req, res) => {
  assertValidId(req.params.id);
  const video = await Video.findById(req.params.id);
  if (!video) throw new AppError("Video not found.", 404);

  let storageDeleted = false;
  let note;
  if (video.video?.publicId) {
    try {
      storageDeleted = await cloudinaryService.deleteVideo(video.video.publicId);
    } catch (err) {
      console.error("Could not delete from Cloudinary:", err.message);
    }
    if (!storageDeleted) console.warn("Orphaned Cloudinary asset, delete it manually:", video.video.publicId);
  } else {
    note = "This video was uploaded before the move to Cloudinary, so its old file was left in the previous storage.";
  }

  await video.deleteOne();
  res.json({ success: true, message: "Video deleted", storageDeleted, ...(note ? { note } : {}) });
});

module.exports = {
  getPublicVideos,
  getPublicVideoById,
  getAdminVideos,
  getVideoStats,
  getAdminVideoById,
  uploadVideo,
  updateVideo,
  deleteVideo,
};
