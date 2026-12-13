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
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (
            id.includes("node_modules/three") ||
            id.includes("node_modules\\three") ||
            id.includes("@react-three") ||
            id.includes("postprocessing")
          ) {
            return "vendor-three";
          }
          if (id.includes("@tanstack")) {
            return "vendor-tanstack";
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
