import User from "../users/user.model.js";
import { USER_STATUSES } from "../users/user.constants.js";
import { findUserById } from "../users/user.service.js";
import { COOKIE_NAME, getCookieOptions } from "./session.constants.js";
import { refreshSessionActivity, revokeSession, validateSession } from "./session.service.js";

function buildUnauthorizedResponse(res, message = "Authentication required") {
  res.clearCookie?.(COOKIE_NAME, getCookieOptions());
  return res.status(401).json({
    success: false,
    message,
    code: "UNAUTHORIZED",
  });
}

function buildServiceUnavailableResponse(
  res,
  message = "Authentication service unavailable",
) {
  res.clearCookie?.(COOKIE_NAME, getCookieOptions());
  return res.status(503).json({
    success: false,
    message,
    code: "SERVICE_UNAVAILABLE",
  });
}

export async function requireAuth(req, res, next) {
  const sessionId = req?.cookies?.[COOKIE_NAME] ?? null;

  if (!sessionId) {
    return buildUnauthorizedResponse(res, "Authentication required");
  }

  try {
    const { status, session } = await validateSession(sessionId);

    if (!session || status === "invalid" || status === "not_found") {
      await revokeSession(sessionId).catch(() => {});
      return buildUnauthorizedResponse(res, "Invalid or expired session");
    }

    if (status === "expired_absolute" || status === "expired_idle") {
      await revokeSession(sessionId).catch(() => {});
      return buildUnauthorizedResponse(res, "Session expired");
    }

    const user = await findUserById(session.userId);
    if (!user) {
      await revokeSession(sessionId).catch(() => {});
      return buildUnauthorizedResponse(res, "Session user not found");
    }

    const userStatus = user.status;
    if (userStatus !== USER_STATUSES.ACTIVE) {
      await revokeSession(sessionId).catch(() => {});
      return buildUnauthorizedResponse(res, "Account is not active");
    }

    const safeUser = user.toObject ? user.toObject() : { ...user };
    delete safeUser.passwordHash;
    req.user = safeUser;
    await refreshSessionActivity(sessionId, session);
    return next();
  } catch (error) {
    await revokeSession(sessionId).catch(() => {});
    return buildServiceUnavailableResponse(
      res,
      "Authentication service unavailable",
    );
  }
}

export default requireAuth;
