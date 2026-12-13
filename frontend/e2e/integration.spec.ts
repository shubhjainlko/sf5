import { expect, test } from "@playwright/test";
import { resolve } from "node:path";

test("uses the live backend for login, search, CSV forecasts, and stability", async ({ page }) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.goto("/login", { waitUntil: "domcontentloaded" });
  await page.getByRole("switch", { name: /lite/i }).click();
  await page.getByLabel(/Operator Callsign/).fill("E2E-OPS");
  await page.getByRole("button", { name: "Conjunction Analyst" }).click();
  await page.locator('form button[type="submit"]').click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByTestId("system-health-trigger")).toHaveText(/SYSTEMS NOMINAL/, { timeout: 25_000 });
  await page.getByTestId("theme-toggle").click();
  await expect(page.locator("html")).toHaveCSS("color-scheme", "light");

  await page.getByRole("link", { name: "Event Queue", exact: true }).first().click();
  await page.getByLabel("Filter timeline events by ID").fill("11953");
  await expect(page.getByTestId("queue-row-11953")).toBeVisible({ timeout: 20_000 });
  await page.getByText("CSV forecasting", { exact: true }).click();
  await page.getByLabel("CDM CSV file").setInputFiles(resolve("../docs/example_cdm_fixture.csv"));
  await page.getByRole("button", { name: "Validate CSV" }).click();
  await page.getByLabel("CSV event").selectOption("test-fixture-alpha");
  await page.getByRole("button", { name: "Forecast selected event" }).click();
  await expect(page.getByRole("table", { name: /test-fixture-alpha/ }).getByRole("row")).toHaveCount(5, { timeout: 35_000 });
  await page.getByTestId("queue-row-11953").getByRole("button", { name: /11953/ }).click();
  await expect(page).toHaveURL(/\/dashboard\/events\/11953$/);
  await expect(page.getByTestId("verdict-headline")).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Compare prediction horizons" }).click();
  await expect(page.getByRole("table", { name: /CDM risk for 11953/ }).getByRole("row")).toHaveCount(5, { timeout: 35_000 });

  await page.getByRole("link", { name: "Stability Lab", exact: true }).first().click();
  await expect(page.getByRole("heading", { name: "Decision Stability Lab" })).toBeVisible({ timeout: 30_000 });
  const probe = page.waitForResponse((res) => res.url().endsWith("/stability/simulate"));
  await page.getByRole("button", { name: "Re-run Stability Probes" }).click();
  expect((await probe).ok()).toBe(true);
  await expect(page.getByTestId("system-health-trigger")).toHaveText(/SYSTEMS NOMINAL/);
  expect(pageErrors).toEqual([]);
});

test("historical replay requests the final recorded CDM only on explicit reveal", async ({ page }) => {
  const outcomes: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname.endsWith("/outcome")) outcomes.push(request.url());
  });
  await page.goto("/dashboard/replay", { waitUntil: "domcontentloaded" });
  const reveal = page.getByRole("button", { name: "Reveal final CDM" });
  await expect(reveal).toBeVisible({ timeout: 30_000 });
  expect(outcomes).toEqual([]);
  const result = page.waitForResponse((response) => new URL(response.url()).pathname.endsWith("/outcome"));
  await reveal.click();
  expect((await result).ok()).toBe(true);
  await expect(page.getByRole("button", { name: "Final CDM Revealed" })).toBeVisible();
  expect(outcomes).toHaveLength(1);
});
