import { createClient } from "redis";
import config from "./env.js";

const redisClient = createClient({ url: config.REDIS_URL });

redisClient.on("error", (err) => {
  console.error("Redis Client Error", err);
});

export async function connectRedis() {
  try {
    if (!redisClient.isOpen) {
      await redisClient.connect();
    }
    console.log("Redis connected");
    return redisClient;
  } catch (err) {
    console.error("Redis connection error:", err);
    throw err;
  }
}

export async function disconnectRedis() {
  try {
    if (redisClient.isOpen) {
      await redisClient.quit();
      console.log("Redis disconnected");
    }
  } catch (err) {
    console.error("Redis disconnect error:", err);
  }
}

export default redisClient;
