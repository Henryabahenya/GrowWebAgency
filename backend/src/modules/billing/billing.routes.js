import express from "express";
import { requireAuth } from "../auth/auth.middleware.js";
import { requireAdmin, requireRoles } from "../auth/authorization.middleware.js";
import { USER_ROLES } from "../users/user.constants.js";
import controller from "./billing.controller.js";
import { validatePaymentPayload } from "./payment.validation.js";

const router = express.Router();
const canReadClientBilling = requireRoles(USER_ROLES.ADMIN, USER_ROLES.CLIENT);
const asyncHandler = (handler) => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);

router.post("/projects/:projectId/quotations", requireAuth, requireAdmin, asyncHandler(controller.createQuote));
router.get("/quotations", requireAuth, canReadClientBilling, asyncHandler(controller.listQuotes));
router.patch("/quotations/:id/send", requireAuth, requireAdmin, asyncHandler(controller.sendQuote));
router.post("/quotations/:id/accept", requireAuth, requireRoles(USER_ROLES.CLIENT), asyncHandler(controller.acceptQuote));
router.post("/quotations/:id/decline", requireAuth, requireRoles(USER_ROLES.CLIENT), asyncHandler(controller.declineQuote));
router.post("/projects/:projectId/invoices", requireAuth, requireAdmin, asyncHandler(controller.createInvoice));
router.get("/invoices", requireAuth, canReadClientBilling, asyncHandler(controller.listInvoices));
router.post("/invoices/:id/payments", requireAuth, requireAdmin, validatePaymentPayload, asyncHandler(controller.recordPayment));

export default router;
