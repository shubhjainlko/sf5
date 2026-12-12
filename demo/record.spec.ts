import fs from "node:fs";
import path from "node:path";
import { expect, test } from "../frontend/node_modules/@playwright/test";

/**
 * Automated 1920x1080 (~75s) Conjunction Replay recording capture.
 *
 * Run via:
 *   npm --prefix frontend run record:demo
 *
 * Export recorded WebM to 30fps MP4 via ffmpeg:
 *   ffmpeg -y -i demo/output/<run-folder>/video.webm -r 30 -c:v libx264 -pix_fmt yuv420p -crf 18 demo/orbitguard_conjunction_demo.mp4
 */
test("records unobstructed 3-scene 1920x1080 OrbitGuard Conjunction Replay", async ({ page }) => {
  const consoleErrors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") {
      consoleErrors.push(msg.text());
    }
  });
  page.on("pageerror", (err) => {
    consoleErrors.push(err.message);
  });

  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto("/dashboard/replay?record=1", { waitUntil: "domcontentloaded" });

  await expect(page.getByTestId("recording-stage-root")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("recording-scene-card")).toBeVisible({ timeout: 15_000 });

  // Wait through all 3 curated scenes (~73.2s) until deterministic closing card appears
  await expect(page.getByTestId("recording-complete")).toBeVisible({ timeout: 105_000 });
  await expect(
    page.getByText("Predict early. Decide intelligently. Preserve satellites.")
  ).toBeVisible();

  // Hold brief Beat on closing card so final MP4 frame clearly settles
  await page.waitForTimeout(1500);

  expect(consoleErrors).toEqual([]);

  const video = page.video();
  if (video) {
    const targetPath = path.resolve(process.cwd(), "../demo/orbitguard_conjunction_demo.webm");
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    await page.close();
    await video.saveAs(targetPath);
  }
});
