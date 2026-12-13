import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  timeout: 120_000,
  retries: 0,
  reporter: [["list"]],
  use: {
    baseURL: process.env.ORBITGUARD_E2E_URL ?? "http://127.0.0.1:5174",
    viewport: { width: 1440, height: 900 },
    channel: "chrome",
    headless: true,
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
