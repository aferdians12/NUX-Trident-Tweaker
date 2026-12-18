import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import fs from "node:fs";
import path from "path";

const isAndroidTarget = process.env.VITE_PLATFORM_TARGET === "android";

function androidSlimDistPlugin() {
  return {
    name: "android-slim-dist",
    closeBundle() {
      if (!isAndroidTarget) return;
      const distDir = path.resolve(__dirname, "dist");
      if (!fs.existsSync(distDir)) return;
      for (const entry of fs.readdirSync(distDir, { withFileTypes: true })) {
        if (!entry.isFile()) continue;
        if (
          entry.name.endsWith(".sqlite") ||
          entry.name.endsWith(".wasm") ||
          entry.name.endsWith(".map")
        ) {
          fs.unlinkSync(path.join(distDir, entry.name));
        }
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), androidSlimDistPlugin()],
  build: {
    sourcemap: false,
  },
  define: {
    __PLATFORM_TARGET__: JSON.stringify(process.env.VITE_PLATFORM_TARGET === "android" ? "android" : "desktop"),
    __CORE_ONLY__: JSON.stringify(process.env.VITE_CORE_ONLY === "true"),
    __EXTRA_TONE_TWEAKER__: JSON.stringify(process.env.VITE_EXTRA_TONE_TWEAKER !== "false"),
    __EXTRA_GUITAR_GATE__: JSON.stringify(process.env.VITE_EXTRA_GUITAR_GATE !== "false"),
    __EXTRA_MATCH_TONE__: JSON.stringify(process.env.VITE_EXTRA_MATCH_TONE !== "false"),
    __EXTRA_PATCH_SHARING__: JSON.stringify(process.env.VITE_EXTRA_PATCH_SHARING !== "false"),
  },
  resolve: {
    alias: {
      "@core": path.resolve(__dirname, "core"),
      "@device": path.resolve(__dirname, "device"),
      "@analysis": path.resolve(__dirname, "analysis"),
      "@research": path.resolve(__dirname, "research"),
      "@matching": path.resolve(__dirname, "matching"),
      "@data": path.resolve(__dirname, "data"),
      "@ui": path.resolve(__dirname, "ui"),
      "@protocol": path.resolve(__dirname, "docs/protocol"),
      "@config": path.resolve(__dirname, "config"),
    },
  },
  server: {
    port: 5173,
    strictPort: true,
    watch: {
      ignored: ["**/src-tauri/**"],
    },
  },
  test: {
    globals: true,
    environment: "node",
    include: ["tests/**/*.test.ts"],
  },
});
