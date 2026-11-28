import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath } from "node:url";

export default defineConfig({
  root: fileURLToPath(new URL("./src/renderer", import.meta.url)),
  base: "./",
  plugins: [react(), tailwindcss()],
  build: {
    // Forge packages the project-level .vite directory.
    outDir: fileURLToPath(new URL("./.vite/renderer/main_window", import.meta.url)),
    emptyOutDir: true,
  },
});
