import { defineConfig } from "vite";

// Tauri ждёт dev-сервер на фиксированном порту
export default defineConfig({
  clearScreen: false,
  server: { port: 1420, strictPort: true },
  envPrefix: ["VITE_", "TAURI_"],
  build: { target: "es2022", outDir: "dist" },
});
