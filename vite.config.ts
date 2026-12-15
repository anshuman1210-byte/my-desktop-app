import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
// @ts-expect-error type error without @types/node package
import process from "node:process";
const host = process.env.TAURI_DEV_HOST;

// https://vite.dev/config/
export default defineConfig(() => ({
  plugins: [react(), tailwindcss()],

  // Vite options tailored for Tauri development and only applied in `tauri dev` or `tauri build`
  clearScreen: false,
  build: {
    sourcemap: false,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: "react-vendor",
              test: /node_modules\/(react|react-dom|scheduler)\//,
              priority: 30,
            },
            {
              name: "query-vendor",
              test: /node_modules\/(@tanstack\/react-query|zustand)\//,
              priority: 25,
            },
            {
              name: "d3-vendor",
              test: /node_modules\/(d3-.*|victory-vendor|internmap)\//,
              priority: 22,
            },
            {
              name: "charts-vendor",
              test: /node_modules\/recharts\//,
              priority: 20,
            },
            {
              name: "icons-vendor",
              test: /node_modules\/lucide-react\//,
              priority: 15,
            },
          ],
        },
      },
    },
  },
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      ignored: ["**/src-tauri/**"],
    },
  },
}));
