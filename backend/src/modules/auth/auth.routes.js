import express from "express";
import controller from "./auth.controller.js";
import { requireAuth } from "./auth.middleware.js";
import { authRateLimit } from "./auth.rateLimit.js";

const router = express.Router();

router.post("/register", authRateLimit({ scope: "register", limit: 10, windowSeconds: 15 * 60 }), controller.register);
router.post("/verify-email", authRateLimit({ scope: "verify-email", limit: 20, windowSeconds: 15 * 60 }), controller.verifyEmail);
router.post("/verify-email/resend", authRateLimit({ scope: "verify-email-resend", limit: 5, windowSeconds: 15 * 60 }), controller.resendVerification);
router.post("/login", authRateLimit({ scope: "login", limit: 10, windowSeconds: 15 * 60 }), controller.login);
router.get("/me", requireAuth, controller.currentUser);
router.post("/logout", controller.logout);
router.post("/logout-all", requireAuth, controller.logoutAll);
router.post("/change-password", requireAuth, authRateLimit({ scope: "change-password", limit: 5, windowSeconds: 15 * 60 }), controller.changePassword);
router.post("/password-reset/request", authRateLimit({ scope: "password-reset-request", limit: 5, windowSeconds: 15 * 60 }), controller.requestPasswordReset);
router.post("/password-reset", authRateLimit({ scope: "password-reset", limit: 5, windowSeconds: 15 * 60 }), controller.resetPassword);

export default router;
