import { USER_ROLES } from "../users/user.constants.js";

export function requireRoles(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ success: false, message: "You are not authorized to perform this action", code: "FORBIDDEN" });
    }
    return next();
  };
}

export const requireAdmin = requireRoles(USER_ROLES.ADMIN);
