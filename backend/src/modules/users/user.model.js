import mongoose from "mongoose";

import {
  TEAM_ROLE_VALUES,
  USER_ROLES,
  USER_STATUSES,
} from "./user.constants.js";

const userSchema = new mongoose.Schema(
  {
    name: {
      firstName: {
        type: String,
        required: true,
        trim: true,
        maxlength: 100,
      },
      lastName: {
        type: String,
        required: true,
        trim: true,
        maxlength: 100,
      },
    },
    email: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      match: [
        /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
        "Please provide a valid email address.",
      ],
    },
    phone: {
      type: String,
      default: null,
      trim: true,
    },
    passwordHash: {
      type: String,
      default: null,
      select: false,
    },
    role: {
      type: String,
      enum: Object.values(USER_ROLES),
      default: USER_ROLES.CLIENT,
      required: true,
    },
    teamRole: {
      type: String,
      enum: [...TEAM_ROLE_VALUES, null],
      default: null,
      validate: {
        validator(value) {
          if (!value) {
            return true;
          }

          return (
            this.role === USER_ROLES.TEAM_MEMBER &&
            TEAM_ROLE_VALUES.includes(value)
          );
        },
        message: "teamRole is only valid when role is TEAM_MEMBER.",
      },
    },
    status: {
      type: String,
      enum: Object.values(USER_STATUSES),
      default: USER_STATUSES.PENDING,
      required: true,
    },
    emailVerifiedAt: {
      type: Date,
      default: null,
    },
    avatar: {
      type: String,
      default: null,
    },
    lastLoginAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
    strict: true,
    collection: "users",
  },
);

userSchema.index(
  { email: 1 },
  {
    unique: true,
    name: "ux_users_email_unique",
  },
);

const User = mongoose.model("User", userSchema);

export default User;
