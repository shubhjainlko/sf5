import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

function preloadSpaceGrotesk(): Plugin {
  return {
    name: "preload-space-grotesk",
    transformIndexHtml: {
      order: "post",
      handler(html, ctx) {
        if (!ctx.bundle) return html;
        const woff2Key = Object.keys(ctx.bundle).find((key) =>
          /space-grotesk-latin-700-normal-.*\.woff2$/.test(key)
        );
        if (!woff2Key) return html;
        return [
          {
            tag: "link",
            attrs: {
              rel: "preload",
              as: "font",
              type: "font/woff2",
              href: `/${woff2Key}`,
              crossorigin: "anonymous",
            },
            injectTo: "head",
          },
        ];
      },
    },
  };
}

export default defineConfig({
  plugins: [react(), preloadSpaceGrotesk()],
  build: {
    chunkSizeWarningLimit: 700, // Three.js alone is ~600 kB minified
    rollupOptions: {
      output: {
        manualChunks(id) {
          const normalized = id.replace(/\\/g, "/");
          if (
            normalized.includes("node_modules/three") ||
            normalized.includes("@react-three") ||
            normalized.includes("postprocessing")
          ) {
            return "vendor-three";
          }
          if (
            normalized.includes("node_modules/recharts") ||
            normalized.includes("node_modules/d3-")
          ) {
            return "vendor-charts";
          }
          if (normalized.includes("@tanstack")) {
            return "vendor-tanstack";
          }
          if (
            normalized.includes("node_modules/react/") ||
            normalized.includes("node_modules/react-dom/") ||
            normalized.includes("node_modules/scheduler/")
          ) {
            return "vendor-react";
          }
          return undefined;
        },
      },
    },
  },
  server: {
    port: 5173,
  },
});
