import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// `VITE_BASE` is the sub-path the static site is served from (GitHub Pages: /vizworks/).
export default defineConfig({
  base: process.env.VITE_BASE ?? "/",
  plugins: [react()],
  server: {
    proxy: { "/api": "http://localhost:8787" },
  },
});
