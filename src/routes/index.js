const { Router } = require("express");
const { adminLimiter } = require("../middleware/rateLimit.middleware");

const router = Router();

router.use("/admin", adminLimiter); // a generous limit on everything under /admin
router.use(require("./adminAuth.routes"));
router.use(require("./video.routes"));
router.use(require("./form.routes"));

module.exports = router;
