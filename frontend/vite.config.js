import { defineConfig } from "vite";

export default defineConfig({
  server: {
    proxy: {
      "/api": {
        target: process.env.GWA_BACKEND_ORIGIN || "http://localhost:5000",
        changeOrigin: true,
      },
    },
  },
});
