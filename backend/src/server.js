import app from "./app.js";
import config from "./config/env.js";
import { connectDatabase, disconnectDatabase } from "./config/database.js";
import { connectRedis, disconnectRedis } from "./config/redis.js";

const PORT = Number(config.PORT);

async function start() {
  try {
    console.log(`Starting server in ${config.NODE_ENV}...`);
    await connectDatabase();
    await connectRedis();

    const server = app.listen(PORT, () => {
      console.log(`Server running in ${config.NODE_ENV} on port ${PORT}`);
    });

    let shuttingDown = false;
    const shutdown = (signal) => {
      if (shuttingDown) return;
      shuttingDown = true;
      console.log(`${signal} received, shutting down gracefully`);
      server.close(async () => {
        await Promise.allSettled([disconnectRedis(), disconnectDatabase()]);
        process.exit(0);
      });
    };
    process.on("SIGTERM", () => shutdown("SIGTERM"));
    process.on("SIGINT", () => shutdown("SIGINT"));
  } catch (err) {
    console.error("Failed to start server:", err);
    process.exit(1);
  }
}

start();
