const { Router } = require("express");
const c = require("../controllers/form.controller");
const { protect } = require("../middleware/auth.middleware");
const { enquiryLimiter } = require("../middleware/rateLimit.middleware");

const router = Router();

// ---- public (website): visitors can ONLY create ----
router.post("/enquiries", enquiryLimiter, c.createEnquiry);

// ---- admin (dashboard) ----
router.get("/admin/enquiries", protect, c.getEnquiries);
router.get("/admin/enquiries/stats", protect, c.getEnquiryStats); // must stay above /:id
router.get("/admin/enquiries/:id", protect, c.getEnquiryById);
router.patch("/admin/enquiries/:id", protect, c.updateEnquiry);
router.delete("/admin/enquiries/:id", protect, c.deleteEnquiry);

module.exports = router;
