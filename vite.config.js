import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
export default defineConfig({
  plugins: [react()],
  envDir: false, // The server owns .env; never load server secrets into Vite.
  server: { proxy: { "/api": "http://localhost:3001" } },
  build: { outDir: "dist" }
});
