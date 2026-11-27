import express from "express";
import { requireAuth } from "../auth/auth.middleware.js";
import { requireAdmin } from "../auth/authorization.middleware.js";
import controller from "./user.controller.js";

const router = express.Router();
router.get("/me", requireAuth, controller.getMyProfile);
router.patch("/me", requireAuth, controller.updateMyProfile);
router.get("/", requireAuth, requireAdmin, controller.listUsers);
router.get("/team", requireAuth, requireAdmin, controller.listTeam);
router.get("/clients", requireAuth, requireAdmin, controller.listClients);
router.get("/team/:id", requireAuth, requireAdmin, controller.getTeamMember);
router.patch("/team/:id", requireAuth, requireAdmin, controller.updateTeamMember);
router.patch("/:id/role", requireAuth, requireAdmin, controller.updateUserRole);
// Keep the established path on the same policy so it cannot bypass self-lockout checks.
router.patch("/:id/access", requireAuth, requireAdmin, controller.updateUserRole);
router.delete("/:id", requireAuth, requireAdmin, controller.deleteUser);
export default router;
