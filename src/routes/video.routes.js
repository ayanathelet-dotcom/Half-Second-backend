const { Router } = require("express");
const c = require("../controllers/video.controller");
const { protect } = require("../middleware/auth.middleware");
const { singleVideo } = require("../middleware/upload.middleware");

const router = Router();

// ---- public (website) ----
router.get("/videos", c.getPublicVideos);
router.get("/videos/:id", c.getPublicVideoById);

// ---- admin (dashboard) ----
router.get("/admin/videos", protect, c.getAdminVideos);
router.get("/admin/videos/stats", protect, c.getVideoStats); // must stay above /:id
router.get("/admin/videos/:id", protect, c.getAdminVideoById);
router.post("/admin/videos", protect, singleVideo, c.uploadVideo);
router.patch("/admin/videos/:id", protect, c.updateVideo);
router.delete("/admin/videos/:id", protect, c.deleteVideo);

module.exports = router;
