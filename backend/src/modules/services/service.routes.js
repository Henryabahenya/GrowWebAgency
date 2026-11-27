import express from "express";
import { requireAuth } from "../auth/auth.middleware.js";
import { requireAdmin } from "../auth/authorization.middleware.js";
import controller from "./service.controller.js";
const router = express.Router();
router.get("/", controller.listServices);
router.post("/", requireAuth, requireAdmin, controller.createService);
router.patch("/:id", requireAuth, requireAdmin, controller.updateService);
export default router;
