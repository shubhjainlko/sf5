import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test.describe("OrbitGuard AI UI/UX Overhaul Smoke & Accessibility Suite", () => {
  test("verifies all core flows, bug fixes, <=3-click/keyboard triage, responsive widths, and 0 critical axe violations", async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") {
        console.error("[BROWSER CONSOLE ERROR]", msg.location().url, msg.text());
        consoleErrors.push(msg.text());
      }
    });
    page.on("pageerror", (err) => {
      console.error("[BROWSER PAGE ERROR]", err.message);
      pageErrors.push(err.message);
    });

    // 1. Landing Page + Hero Showcase Visual + Guided Tour
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByTestId("landing-hero-visual")).toBeVisible();
    const hero = page
      .getByTestId("landing-hero-visual")
      .locator("img");
    await expect.poll(() => hero.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);

    await page.getByTestId("run-pitch-demo-btn").click();
    await expect(page.getByTestId("pitch-tour-modal")).toBeVisible();
    await page.getByRole("button", { name: "Close guided tour" }).click();

    const landingAxe = await new AxeBuilder({ page }).analyze();
    expect(landingAxe.violations.filter((v) => v.impact === "critical")).toEqual([]);

    // 2. Mission Control at 1280px (3D defaults collapsed < 1440px, KPIs & queue visible)
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.locator('a[href="/dashboard"]').first().click();
    await expect(page.getByTestId("guardrail-badge")).toBeVisible();
    await expect(page.getByTestId("system-health-trigger")).toBeVisible();
    await expect(page.getByTestId("mission-toggle-3d")).toHaveAttribute("aria-expanded", "false");

    // Verify System Health Popover opens cleanly
    await page.getByTestId("system-health-trigger").click();
    await expect(page.getByTestId("system-health-popover")).toBeVisible();
    await page.getByRole("button", { name: "Close system health details" }).click();

    // Verify Global Command Palette shortcut (Ctrl+K)
    await page.keyboard.press("Control+k");
    await expect(page.getByTestId("global-command-palette")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("global-command-palette")).toBeHidden();

    // 3. <= 3-Click Decision Flow: Mission Control -> Collision Center (11953) -> Rationale -> Approve
    await page.getByTestId("queue-row-11953").getByRole("link").click();
    await expect(page).toHaveURL(/\/dashboard\/events\/11953/);
    await expect(page.getByTestId("verdict-headline")).toBeVisible({ timeout: 15_000 });

    // Verify Rationale input & Approve/Override/Defer are NOT clipped below 800px fold
    const rationaleBox = await page.getByLabel(/Audit Rationale/i).boundingBox();
    const approveBox = await page.getByTestId("approve-btn").boundingBox();
    expect(rationaleBox).not.toBeNull();
    expect(approveBox).not.toBeNull();
    expect((approveBox?.y ?? 9999) + (approveBox?.height ?? 0)).toBeLessThanOrEqual(805);

    // Fill rationale & click Approve
    await page.getByLabel(/Audit Rationale/i).fill("Playwright verified rising log10 risk trend at T-48h cutoff.");
    await page.getByTestId("approve-btn").click();
    await expect(page.getByTestId("audit-toast")).toBeVisible({ timeout: 10_000 });

    const ccAxe = await new AxeBuilder({ page }).analyze();
    expect(ccAxe.violations.filter((v) => v.impact === "critical")).toEqual([]);

    // Trade-off curve for low-risk event 6124 renders curve path and current operating marker
    await page.locator('a[href="/dashboard/tradeoff"]').first().click();
    await page.getByLabel("Switch active conjunction event").selectOption("6124");
    const tradeoffSvg = page.getByRole("img", { name: /operating trade-off curve/i });
    await expect(tradeoffSvg).toBeVisible();
    const pathD = await tradeoffSvg.locator("path").first().getAttribute("d");
    expect(pathD?.length ?? 0).toBeGreaterThan(10);
    await expect(tradeoffSvg.getByText(/Current \(/i)).toBeVisible();

    // Evaluation view uses adaptive X-axis scale and labeled Y-axis
    await page.locator('a[href="/dashboard/evaluation"]').first().click();
    const evalSvg = page.getByRole("img", { name: /Evaluation chart comparing missed threats/i });
    await expect(evalSvg).toBeVisible({ timeout: 30_000 });
    await expect(evalSvg.getByText("Missed threats (%)")).toBeVisible();
    await expect(page.getByText(/Data Provenance & Benchmark Scope/i)).toBeVisible();

    // Replay settles from Establishing state and supports 2D fallback toggle
    await page.locator('a[href="/dashboard/replay"]').first().click();
    await expect(page.getByTestId("replay-stage-container")).toBeVisible();
    await expect(page.getByTestId("replay-shot-badge")).toBeVisible({ timeout: 15_000 });
    await page.getByTestId("replay-2d-toggle").click();
    await expect(page.getByTestId("replay-2d-fallback")).toBeVisible();

    // Audit Log export/verification and Settings page controls
    await page.locator('a[href="/dashboard/audit"]').first().click();
    await expect(page.getByTestId("audit-export-csv")).toBeVisible();
    await page.getByRole("button", { name: "Check hash format" }).first().click();
    await expect(page.getByRole("button", { name: /Valid.*format/i }).first()).toBeVisible();

    await page.locator('a[href="/dashboard/settings"]').first().click();
    await expect(page.getByTestId("settings-dev-fps-toggle")).toBeVisible();

    // 8. Responsive check at 1920px and 375px mobile (zero horizontal overflow on dashboard)
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.locator('a[href="/dashboard"]').first().click();
    const overflow1920 = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 2
    );
    expect(overflow1920).toBe(false);

    await page.setViewportSize({ width: 375, height: 812 });
    await expect(page.getByRole("heading", { name: "Mission Control" })).toBeVisible();
    const overflow375 = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 2
    );
    expect(overflow375).toBe(false);

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test("verifies PolicySelector, source popover, /dashboard/policies, and event comparison chip", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/dashboard/events/11953", { waitUntil: "domcontentloaded" });

    await expect(page.getByTestId("policy-selector")).toBeVisible({ timeout: 15_000 });
    await page.getByTestId("policy-source-info").click();
    await expect(page.getByTestId("policy-source-popover")).toBeVisible();
    await page.getByRole("button", { name: "Close policy source note" }).click();

    await page.goto("/dashboard/policies", { waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("policy-row-kelvins_esa")).toBeVisible({ timeout: 75_000 });
    await expect(page.getByTestId("policy-row-nasa_cara")).toBeVisible();
    await expect(page.getByTestId("low-power-banner")).toBeVisible();
  });

  test("verifies /dashboard/workload KPI cards, gain curve, capacity slider, and queue coverage bar", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/dashboard/workload", { waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("workload-run-meta")).toBeVisible({ timeout: 75_000 });
    await expect(page.getByTestId("workload-kpi-90")).toBeVisible();
    await expect(page.getByTestId("workload-kpi-95")).toBeVisible();
    await expect(page.getByTestId("workload-kpi-99")).toBeVisible();
    await expect(page.getByTestId("workload-missed-comparison")).toBeVisible();
    await expect(page.getByTestId("workload-hours-saved")).toBeHidden();

    await page.getByTestId("workload-minutes-input").fill("12");
    await expect(page.getByTestId("workload-hours-saved")).toBeVisible({ timeout: 10_000 });
  });

  test("verifies /dashboard/selective AURC, coverage slider, and honesty readout", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/dashboard/selective", { waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("selective-ours-aurc")).toBeVisible({ timeout: 75_000 });
    await expect(page.getByTestId("selective-slider-readout")).toContainText("Auto-decided: 80%");
    await page.getByTestId("selective-coverage-slider").fill("0");
    await expect(page.getByTestId("selective-slider-readout")).toContainText("Auto-decided: 0%");
  });

  test("verifies /dashboard/leadtime sweep, common-subset toggle, and DecisionRibbon", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/dashboard/leadtime", { waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("leadtime-view")).toBeVisible({ timeout: 75_000 });
    const response = await page.request.get("/health");
    expect((await response.json()).leadtime_available, "Lead-time sweep requires leadtime_model.joblib").toBe(true);
    await expect(page.getByTestId("leadtime-low-power-banner")).toBeVisible({ timeout: 75_000 });
    await expect(page.getByTestId("leadtime-stable-histogram")).toBeVisible();
    await page.getByTestId("leadtime-toggle-common").click();
    await expect(page.getByTestId("leadtime-low-power-banner")).toBeVisible();

    await page.goto("/dashboard/events/11953", { waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("decision-ribbon")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("ribbon-chip-T-2d")).toBeVisible();
  });
});
