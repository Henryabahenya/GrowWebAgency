import express from "express";
import crypto from "node:crypto";
import { requireAuth } from "../auth/auth.middleware.js";
import Project from "../projects/project.model.js";
import { canAccessProject } from "../projects/project.controller.js";
import { AuditEvent, FileRecord, Message } from "./collaboration.model.js";

const router = express.Router();
const allowedMimeTypes = new Set(["application/pdf", "image/png", "image/jpeg", "text/plain"]);
const maxFileSize = 10 * 1024 * 1024;

function fail(res, status, message, code) {
  return res.status(status).json({ success: false, message, code });
}

function asyncHandler(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}

function publicFile(file) {
  const { storageKey, ...metadata } = file;
  return metadata;
}

async function getAccessibleProject(req, res) {
  const project = await Project.findById(req.params.projectId).lean();
  if (!project || !(await canAccessProject(req.user, project))) {
    fail(res, 403, "Forbidden", "FORBIDDEN");
    return null;
  }
  return project;
}

router.get(
  "/projects/:projectId/messages",
  requireAuth,
  asyncHandler(async (req, res) => {
    const project = await getAccessibleProject(req, res);
    if (!project) return;
    const messages = await Message.find({ project: project._id }).sort({ createdAt: 1 }).lean();
    return res.json({ success: true, data: { messages } });
  }),
);

router.post(
  "/projects/:projectId/messages",
  requireAuth,
  asyncHandler(async (req, res) => {
    const project = await getAccessibleProject(req, res);
    if (!project) return;
    if (typeof req.body?.body !== "string" || !req.body.body.trim() || req.body.body.length > 5000) {
      return fail(res, 400, "Invalid message", "BAD_REQUEST");
    }

    const message = await Message.create({ project: project._id, author: req.user._id, body: req.body.body });
    await AuditEvent.create({ actor: req.user._id, action: "MESSAGE_CREATED", resourceType: "PROJECT", resourceId: String(project._id) });
    return res.status(201).json({ success: true, data: { message } });
  }),
);

router.post(
  "/projects/:projectId/files",
  requireAuth,
  asyncHandler(async (req, res) => {
    const project = await getAccessibleProject(req, res);
    if (!project) return;
    const file = req.body ?? {};
    if (
      typeof file.name !== "string" ||
      !file.name.trim() ||
      file.name.length > 255 ||
      !allowedMimeTypes.has(file.mimeType) ||
      !Number.isInteger(file.size) ||
      file.size < 1 ||
      file.size > maxFileSize
    ) {
      return fail(res, 400, "Invalid file metadata", "BAD_REQUEST");
    }

    const record = await FileRecord.create({
      project: project._id,
      uploadedBy: req.user._id,
      name: file.name.trim(),
      mimeType: file.mimeType,
      size: file.size,
      storageKey: crypto.randomUUID(),
    });
    await AuditEvent.create({ actor: req.user._id, action: "FILE_REGISTERED", resourceType: "PROJECT", resourceId: String(project._id) });
    return res.status(201).json({ success: true, data: { file: publicFile(record.toObject()) } });
  }),
);

router.get(
  "/projects/:projectId/files",
  requireAuth,
  asyncHandler(async (req, res) => {
    const project = await getAccessibleProject(req, res);
    if (!project) return;
    const files = await FileRecord.find({ project: project._id }).sort({ createdAt: -1 }).lean();
    return res.json({ success: true, data: { files: files.map(publicFile) } });
  }),
);

router.delete(
  "/projects/:projectId/files/:fileId",
  requireAuth,
  asyncHandler(async (req, res) => {
    const project = await getAccessibleProject(req, res);
    if (!project) return;
    const file = await FileRecord.findOne({ _id: req.params.fileId, project: project._id });
    if (!file) return fail(res, 404, "File not found", "NOT_FOUND");
    if (req.user.role !== "ADMIN" && String(file.uploadedBy) !== String(req.user._id)) {
      return fail(res, 403, "Only the uploader or an admin can delete this file", "FORBIDDEN");
    }
    await file.deleteOne();
    await AuditEvent.create({
      actor: req.user._id,
      action: "FILE_DELETED",
      resourceType: "PROJECT",
      resourceId: String(project._id),
      metadata: { fileId: String(file._id), name: file.name },
    });
    return res.status(204).send();
  }),
);

export default router;
