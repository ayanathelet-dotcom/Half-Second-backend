const cloudinary = require("../config/cloudinary");
const { config } = require("../config/env");
const AppError = require("../utils/AppError");

// The poster image: a frame from 1 second in, at most 1280px wide.
// The SAME settings are used when creating it at upload time and when building its URL, so the URL points to
// the image Cloudinary already made. (Free plans cannot transform large videos on the fly, so we never rely on that.)
const POSTER = { start_offset: "1", width: 1280, crop: "limit" };

const posterUrl = (publicId) =>
  cloudinary.url(publicId, { resource_type: "video", secure: true, format: "jpg", transformation: [POSTER] });

function assertConfigured() {
  if (!config.cloudinary.configured) {
    throw new AppError("Video storage is not configured yet. Add your Cloudinary keys to the server settings.", 503);
  }
}

// Uploads a video from disk in chunks. Videos MUST use resource_type "video" (the large-upload helper defaults to "raw").
function uploadVideo(filePath, { publicId }) {
  assertConfigured();
  return new Promise((resolve, reject) => {
    cloudinary.uploader.upload_large(
      filePath,
      {
        resource_type: "video",
        folder: config.cloudinary.folder,
        public_id: publicId,
        chunk_size: config.cloudinary.chunkMB * 1024 * 1024,
        overwrite: false,
        unique_filename: false,
        eager: [{ ...POSTER, format: "jpg" }],
        eager_async: true, // create the poster in the background so the upload returns quickly
      },
      (error, result) => {
        if (error) {
          const detail = error.message || "unknown error";
          const tooBig = /file size|too large|exceed/i.test(detail);
          return reject(
            new AppError(
              tooBig
                ? "Cloudinary rejected the file because it is larger than your plan allows (Free plan: 100 MB)."
                : `Video upload to Cloudinary failed: ${detail}`,
              tooBig ? 413 : 502
            )
          );
        }
        resolve({
          publicId: result.public_id,
          url: result.secure_url,
          thumbnailUrl: posterUrl(result.public_id),
          bytes: result.bytes,
          duration: result.duration,
          format: result.format,
        });
      }
    );
  });
}

// Deletes the video from Cloudinary. Returns true if it is gone (or was already gone), false if the call failed.
async function deleteVideo(publicId) {
  assertConfigured();
  try {
    const res = await cloudinary.uploader.destroy(publicId, { resource_type: "video", invalidate: true });
    return res.result === "ok" || res.result === "not found";
  } catch (err) {
    console.error("Cloudinary delete failed:", err.message || err);
    return false;
  }
}

module.exports = { uploadVideo, deleteVideo, posterUrl };
