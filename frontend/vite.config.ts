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
  server: {
    port: 5173,
  },
});
