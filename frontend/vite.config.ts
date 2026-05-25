import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// In dev, proxy /api to the backend so the SPA and API share an origin.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    host: true,
    port: 5173,
    proxy: {
      // ws:true so the /api/ws/query WebSocket is proxied during dev too.
      "/api": { target: "http://localhost:8000", changeOrigin: true, ws: true },
    },
  },
});
