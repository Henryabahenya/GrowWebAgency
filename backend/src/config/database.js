import mongoose from "mongoose";
import config from "./env.js";

export async function connectDatabase() {
  try {
    await mongoose.connect(config.MONGODB_URI);
    console.log("MongoDB connected");
    return mongoose.connection;
  } catch (err) {
    console.error("MongoDB connection error:", err);
    throw err;
  }
}

export async function disconnectDatabase() {
  try {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
      console.log("MongoDB disconnected");
    }
  } catch (err) {
    console.error("MongoDB disconnect error:", err);
  }
}

export default connectDatabase;
