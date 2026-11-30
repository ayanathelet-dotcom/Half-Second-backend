// Copies videos that were uploaded to ImageKit into Cloudinary and updates their records.
//   npm run migrate:imagekit -- --dry-run   shows what would happen, changes nothing
//   npm run migrate:imagekit                does it
// The old ImageKit URL is saved in video.legacyUrl so you can roll back. Nothing is deleted from ImageKit.
// Needs MONGO_URI and your Cloudinary keys in .env, and the old ImageKit URLs must still be reachable.
require("dotenv").config();
const mongoose = require("mongoose");
const { v4: uuidv4 } = require("uuid");
const Video = require("../src/models/video.model");
const cloudinary = require("../src/config/cloudinary");
const { config } = require("../src/config/env");
const { posterUrl } = require("../src/services/cloudinary.service");

const dryRun = process.argv.includes("--dry-run");

async function run() {
  if (!config.mongoUri || !config.cloudinary.configured) {
    console.error("Set MONGO_URI and your Cloudinary keys in .env first.");
    process.exit(1);
  }
  await mongoose.connect(config.mongoUri, { serverSelectionTimeoutMS: 10000 });

  // videos with no Cloudinary id are the old ones
  const legacy = await Video.find({ "video.publicId": { $in: [null, ""] } });
  console.log(`${legacy.length} video(s) to migrate${dryRun ? " (dry run, nothing will change)" : ""}.`);

  let ok = 0;
  let failed = 0;
  for (const doc of legacy) {
    const oldUrl = doc.video.url;
    console.log(`- "${doc.name}"  ${oldUrl}`);
    if (dryRun) continue;
    try {
      const res = await cloudinary.uploader.upload(oldUrl, {
        resource_type: "video",
        folder: config.cloudinary.folder,
        public_id: uuidv4(),
        overwrite: false,
        unique_filename: false,
        eager: [{ start_offset: "1", width: 1280, crop: "limit", format: "jpg" }],
        eager_async: true,
      });
      doc.video = {
        url: res.secure_url,
        thumbnailUrl: posterUrl(res.public_id),
        publicId: res.public_id,
        provider: "cloudinary",
        legacyUrl: oldUrl,
        fileId: doc.video.fileId,
        bytes: res.bytes,
        duration: res.duration,
        format: res.format,
      };
      await doc.save();
      ok++;
      console.log("  migrated");
    } catch (err) {
      failed++;
      console.error("  failed:", err.message || err);
    }
  }

  if (!dryRun) console.log(`Done. ${ok} migrated, ${failed} failed.`);
  await mongoose.disconnect();
}

run().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
