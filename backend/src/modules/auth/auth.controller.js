import {
  hashPassword,
  validatePassword,
  verifyPassword,
} from "../../utils/password.js";
import {
  createRegisteredUser,
  findUserByEmail,
  findUserById,
  findUserByEmailWithPassword,
  findUserByIdWithPassword,
  sanitizeUser,
  setLastLoginAt,
  setPasswordHash,
} from "../users/user.service.js";
import {
  buildPublicUserPayload,
  validateEmail,
} from "../users/user.validation.js";
import emailVerification from "./emailVerification.service.js";
import User from "../users/user.model.js";
import emailJob from "../../jobs/email.job.js";
import events from "../../events/events.js";
import passwordReset from "./passwordReset.service.js";
import { COOKIE_NAME, getCookieOptions } from "./session.constants.js";
import {
  createSession,
  revokeAllUserSessions,
  revokeSession,
} from "./session.service.js";
import { USER_STATUSES } from "../users/user.constants.js";

function isDuplicateKeyError(error) {
  return error && (error.code === 11000 || error.code === "11000");
}

function isMongoFailure(error) {
  return Boolean(error && error.name === "MongoServerError");
}

function emitPostCommitEvent(eventName, payload) {
  try {
    events.emit(eventName, payload);
  } catch (_) {
    // Post-commit side effects are intentionally isolated from the primary operation.
    // A failed event listener should not cause a completed MongoDB/Redis state change to appear failed.
  }
}

function genericCredentialsResponse(res) {
  return res.status(401).json({
    success: false,
    message: "Invalid email or password",
    code: "INVALID_CREDENTIALS",
  });
}

function clearSessionCookie(res) {
  res.clearCookie?.(COOKIE_NAME, getCookieOptions());
}

function safeResetResponse(res) {
  return res.status(200).json({
    success: true,
    message: "If an account exists, a password-reset email will be sent",
    code: "OK",
  });
}

export async function register(req, res, next) {
  try {
    const data = req.body ?? {};

    if (!data.firstName || !data.lastName) {
      return res.status(400).json({
        success: false,
        message: "Name required",
        code: "BAD_REQUEST",
      });
    }
    if (!data.email) {
      return res.status(400).json({
        success: false,
        message: "Email required",
        code: "BAD_REQUEST",
      });
    }
    if (!data.password) {
      return res.status(400).json({
        success: false,
        message: "Password required",
        code: "BAD_REQUEST",
      });
    }

    validatePassword(data.password);

    const existingUser = await findUserByEmail(data.email);
    if (existingUser) {
      return res.status(409).json({
        success: false,
        message: "That account already exists in the database.",
        code: "ACCOUNT_ALREADY_EXISTS",
      });
    }

    const passwordHash = await hashPassword(data.password);
    const payload = buildPublicUserPayload({
      firstName: data.firstName,
      lastName: data.lastName,
      email: data.email,
      phone: data.phone,
      passwordHash,
    });

    let user;
    let isBootstrapAdmin = false;
    try {
      ({ user, isBootstrapAdmin } = await createRegisteredUser(payload));
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        return res.status(409).json({
          success: false,
          message: "That account already exists in the database.",
          code: "ACCOUNT_ALREADY_EXISTS",
        });
      }

      if (error && error.name === "ValidationError") {
        return res.status(400).json({
          success: false,
          message: "Unable to create account",
          code: "INVALID_INPUT",
        });
      }

      return res.status(503).json({
        success: false,
        message: "Database unavailable",
        code: "SERVICE_UNAVAILABLE",
      });
    }

    if (!isBootstrapAdmin && user.status === "PENDING") {
      let tokenRaw;
      try {
        const result = await emailVerification.createVerificationToken(
          String(user._id),
        );
        tokenRaw = result.raw;
      } catch {
        try {
          if (user?._id) await User.deleteOne({ _id: user._id });
        } catch (_) {}
        return res.status(503).json({
          success: false,
          message: "Service unavailable",
          code: "SERVICE_UNAVAILABLE",
        });
      }

      try {
        emailJob.enqueueEmailJob("EMAIL_VERIFICATION", {
          to: user.email,
          token: tokenRaw,
        });
      } catch {
        try {
          if (user?._id) await User.deleteOne({ _id: user._id });
        } catch (_) {}
        return res.status(503).json({
          success: false,
          message: "Verification email service unavailable",
          code: "SERVICE_UNAVAILABLE",
        });
      }
    }

    emitPostCommitEvent("USER_REGISTERED", { userId: String(user._id) });

    return res.status(201).json({
      success: true,
      data: {
        id: String(user._id),
        name: user.name,
        email: user.email,
        role: user.role,
        status: user.status,
      },
    });
  } catch (error) {
    return next(error);
  }
}

export async function verifyEmail(req, res, next) {
  try {
    const token = (req.body && req.body.token) || null;
    if (!token) {
      return res.status(400).json({
        success: false,
        message: "token required",
        code: "BAD_REQUEST",
      });
    }

    let record;
    try {
      record = await emailVerification.consumeVerificationToken(token);
    } catch (error) {
      return res.status(503).json({
        success: false,
        message: "Service unavailable",
        code: "SERVICE_UNAVAILABLE",
      });
    }

    if (!record) {
      return res.status(400).json({
        success: false,
        message: "Invalid or expired token",
        code: "INVALID_TOKEN",
      });
    }

    const userId = record.userId;
    let updatedUser;
    try {
      updatedUser = await User.findOneAndUpdate(
        { _id: userId, status: "PENDING" },
        {
          $set: {
            status: "ACTIVE",
            emailVerifiedAt: new Date(),
          },
        },
        { new: true },
      );
    } catch (error) {
      return res.status(503).json({
        success: false,
        message: "Database unavailable",
        code: "SERVICE_UNAVAILABLE",
      });
    }

    if (!updatedUser) {
      return res.status(400).json({
        success: false,
        message: "Invalid or expired token",
        code: "INVALID_TOKEN",
      });
    }

    emitPostCommitEvent("EMAIL_VERIFIED", { userId: String(updatedUser._id) });

    return res.status(200).json({
      success: true,
      message: "Email verified",
      code: "OK",
    });
  } catch (error) {
    return next(error);
  }
}

export async function resendVerification(req, res, next) {
  try {
    const email = (req.body && req.body.email) || null;
    if (!email) {
      return res.status(400).json({
        success: false,
        message: "email required",
        code: "BAD_REQUEST",
      });
    }

    let user;
    try {
      user = await findUserByEmail(email);
    } catch (error) {
      return res.status(503).json({
        success: false,
        message: "Service unavailable",
        code: "SERVICE_UNAVAILABLE",
      });
    }

    const safeResponse = () =>
      res.status(200).json({
        success: true,
        message: "If an account exists, a verification email will be sent",
        code: "OK",
      });

    if (!user) return safeResponse();
    if (user.status === "ACTIVE") return safeResponse();

    try {
      const { raw } = await emailVerification.createVerificationToken(
        String(user._id),
      );
      emailJob.enqueueEmailJob("EMAIL_VERIFICATION_RESEND", {
        to: user.email,
        token: raw,
      });
    } catch (error) {
      return res.status(503).json({
        success: false,
        message: "Service unavailable",
        code: "SERVICE_UNAVAILABLE",
      });
    }

    emitPostCommitEvent("EMAIL_VERIFICATION_RESENT", {
      userId: String(user._id),
    });

    return safeResponse();
  } catch (error) {
    return next(error);
  }
}

export async function login(req, res, next) {
  try {
    const { email, password } = req.body ?? {};
    if (!email || !password) return genericCredentialsResponse(res);
    let normalizedEmail;
    try {
      normalizedEmail = validateEmail(email);
    } catch {
      return genericCredentialsResponse(res);
    }
    const user = await findUserByEmailWithPassword(normalizedEmail);
    if (!user || !(await verifyPassword(password, user.passwordHash)))
      return genericCredentialsResponse(res);
    if (user.status !== USER_STATUSES.ACTIVE) {
      return genericCredentialsResponse(res);
    }
    const now = new Date();
    await setLastLoginAt(String(user._id), now);
    const { session } = await createSession(String(user._id), { res });
    emitPostCommitEvent("USER_LOGGED_IN", { userId: String(user._id) });
    return res.status(200).json({
      success: true,
      data: {
        user: sanitizeUser({ ...user, lastLoginAt: now }),
        sessionExpiresAt: session.expiresAt,
      },
    });
  } catch (error) {
    return res.status(503).json({
      success: false,
      message: "Authentication service unavailable",
      code: "SERVICE_UNAVAILABLE",
    });
  }
}

export async function currentUser(req, res) {
  return res
    .status(200)
    .json({ success: true, data: { user: sanitizeUser(req.user) } });
}

export async function logout(req, res) {
  const sessionId = req?.cookies?.[COOKIE_NAME];
  try {
    if (sessionId) await revokeSession(sessionId);
    clearSessionCookie(res);
    return res.status(204).send();
  } catch {
    clearSessionCookie(res);
    return res.status(503).json({
      success: false,
      message: "Authentication service unavailable",
      code: "SERVICE_UNAVAILABLE",
    });
  }
}

export async function logoutAll(req, res) {
  try {
    const revoked = await revokeAllUserSessions(String(req.user._id));
    clearSessionCookie(res);
    emitPostCommitEvent("USER_LOGGED_OUT_ALL", {
      userId: String(req.user._id),
    });
    return res
      .status(200)
      .json({ success: true, data: { revokedSessions: revoked } });
  } catch {
    return res.status(503).json({
      success: false,
      message: "Authentication service unavailable",
      code: "SERVICE_UNAVAILABLE",
    });
  }
}

export async function changePassword(req, res) {
  try {
    const { currentPassword, newPassword } = req.body ?? {};
    if (!currentPassword || !newPassword)
      return res.status(400).json({
        success: false,
        message: "Current and new passwords are required",
        code: "BAD_REQUEST",
      });
    validatePassword(newPassword);
    const user = await findUserByIdWithPassword(String(req.user._id));
    if (!user || !(await verifyPassword(currentPassword, user.passwordHash))) {
      return res.status(401).json({
        success: false,
        message: "Current password is incorrect",
        code: "INVALID_CREDENTIALS",
      });
    }
    if (currentPassword === newPassword)
      return res.status(400).json({
        success: false,
        message: "New password must differ from current password",
        code: "BAD_REQUEST",
      });
    await setPasswordHash(String(user._id), await hashPassword(newPassword));
    await revokeAllUserSessions(String(user._id));
    clearSessionCookie(res);
    emitPostCommitEvent("PASSWORD_CHANGED", { userId: String(user._id) });
    return res.status(200).json({
      success: true,
      message: "Password changed. Please sign in again.",
      code: "OK",
    });
  } catch (error) {
    if (error?.message?.startsWith("Password"))
      return res
        .status(400)
        .json({ success: false, message: error.message, code: "BAD_REQUEST" });
    return res.status(503).json({
      success: false,
      message: "Authentication service unavailable",
      code: "SERVICE_UNAVAILABLE",
    });
  }
}

export async function requestPasswordReset(req, res) {
  try {
    const email = req.body?.email;
    if (!email) return safeResetResponse(res);
    const user = await findUserByEmail(email);
    if (user?.status === USER_STATUSES.ACTIVE) {
      const { raw } = await passwordReset.createPasswordResetToken(
        String(user._id),
      );
      emailJob.enqueueEmailJob("PASSWORD_RESET", {
        to: user.email,
        token: raw,
      });
      emitPostCommitEvent("PASSWORD_RESET_REQUESTED", {
        userId: String(user._id),
      });
    }
    return safeResetResponse(res);
  } catch {
    return res.status(503).json({
      success: false,
      message: "Authentication service unavailable",
      code: "SERVICE_UNAVAILABLE",
    });
  }
}

export async function resetPassword(req, res) {
  try {
    const { token, password } = req.body ?? {};
    if (!token || !password)
      return res.status(400).json({
        success: false,
        message: "Token and password are required",
        code: "BAD_REQUEST",
      });
    validatePassword(password);
    const record = await passwordReset.consumePasswordResetToken(token);
    if (!record)
      return res.status(400).json({
        success: false,
        message: "Invalid or expired token",
        code: "INVALID_TOKEN",
      });
    const user = await findUserById(record.userId);
    if (!user || user.status !== USER_STATUSES.ACTIVE)
      return res.status(400).json({
        success: false,
        message: "Invalid or expired token",
        code: "INVALID_TOKEN",
      });
    await setPasswordHash(record.userId, await hashPassword(password));
    await revokeAllUserSessions(record.userId);
    clearSessionCookie(res);
    emitPostCommitEvent("PASSWORD_RESET", { userId: record.userId });
    return res.status(200).json({
      success: true,
      message: "Password reset. Please sign in.",
      code: "OK",
    });
  } catch (error) {
    if (error?.message?.startsWith("Password"))
      return res
        .status(400)
        .json({ success: false, message: error.message, code: "BAD_REQUEST" });
    return res.status(503).json({
      success: false,
      message: "Authentication service unavailable",
      code: "SERVICE_UNAVAILABLE",
    });
  }
}

export default {
  register,
  verifyEmail,
  resendVerification,
  login,
  currentUser,
  logout,
  logoutAll,
  changePassword,
  requestPasswordReset,
  resetPassword,
};
