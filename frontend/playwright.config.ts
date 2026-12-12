import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "../demo",
  timeout: 130_000,
  retries: 0,
  outputDir: "../demo/output",
  use: {
    baseURL: "http://127.0.0.1:5173",
    viewport: { width: 1920, height: 1080 },
    channel: "chrome",
    headless: true,
    video: {
      mode: "on",
      size: { width: 1920, height: 1080 },
    },
    launchOptions: {
      args: [
        "--enable-webgl",
        "--ignore-gpu-blocklist",
        "--use-gl=angle",
        "--use-angle=swiftshader-webgl",
      ],
    },
  },
});
