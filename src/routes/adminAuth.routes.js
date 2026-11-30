const { Router } = require("express");
const { login, logout, getMe, changePassword } = require("../controllers/adminAuth.controller");
const { protect } = require("../middleware/auth.middleware");
const { loginLimiter } = require("../middleware/rateLimit.middleware");

const router = Router();

router.post("/admin/auth/login", loginLimiter, login);
router.post("/admin/auth/logout", logout);
router.get("/admin/auth/me", protect, getMe);
router.patch("/admin/auth/password", protect, changePassword);

module.exports = router;
