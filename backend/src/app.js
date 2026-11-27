import express from "express";
import helmet from "helmet";
import cors from "cors";
import cookieParser from "cookie-parser";
import notFound from "./middleware/notFound.js";
import errorHandler from "./middleware/errorHandler.js";
import authRoutes from "./modules/auth/auth.routes.js";
import userRoutes from "./modules/users/user.routes.js";
import serviceRoutes from "./modules/services/service.routes.js";
import leadRoutes from "./modules/leads/lead.routes.js";
import projectRoutes from "./modules/projects/project.routes.js";
import billingRoutes from "./modules/billing/billing.routes.js";
import collaborationRoutes from "./modules/collaboration/collaboration.routes.js";
import config from "./config/env.js";

const app = express();

app.use(helmet());
if (config.TRUST_PROXY_HOPS > 0) app.set("trust proxy", config.TRUST_PROXY_HOPS);
app.use(cors({
  origin(origin, callback) {
    if (!origin || config.CORS_ORIGINS.includes(origin)) return callback(null, true);
    return callback(null, false);
  },
  credentials: true,
  methods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type"],
}));
app.use(express.json({ limit: "100kb" }));
app.use(cookieParser());

app.get("/api/v1/health", (req, res) => {
  res.json({ success: true, data: { status: "ok" } });
});

app.use("/api/v1/auth", authRoutes);
app.use("/api/v1/users", userRoutes);
app.use("/api/v1/services", serviceRoutes);
app.use("/api/v1/project-requests", leadRoutes);
app.use("/api/v1/projects", projectRoutes);
app.use("/api/v1", billingRoutes);
app.use("/api/v1", collaborationRoutes);

app.use(notFound);
app.use(errorHandler);

export default app;
