import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await page.getByRole("button", { name: "Simulation bench" }).click();
  await expect(page.getByRole("heading", { name: /Touch the idea/i })).toBeVisible();
  page.__labErrors = errors;
});

test("a tick can move backward and forward without changing the snapshot", async ({
  page,
}, testInfo) => {
  await expect(page.locator(".header-status b")).toHaveText("0000");
  await page.getByTestId("step-forward").click();
  await expect(page.locator(".header-status b")).toHaveText("0001");
  const tickOneTimecode = await page.locator(".transport-meta strong").first().textContent();

  await page.getByTestId("step-back").click();
  await expect(page.locator(".header-status b")).toHaveText("0000");
  await page.getByTestId("step-forward").click();
  await expect(page.locator(".header-status b")).toHaveText("0001");
  await expect(page.locator(".transport-meta strong").first()).toHaveText(
    tickOneTimecode ?? "",
  );

  await page.screenshot({ path: testInfo.outputPath("tick-travel.png"), fullPage: true });
});

test("pads, channel holds, packet bytes and proof links are interactive", async ({
  page,
}, testInfo) => {
  await page.getByTestId("pad-1").click();
  await expect(page.getByTestId("pad-1")).toHaveClass(/is-active/);
  await page.getByTestId("step-forward").click();
  await page.getByRole("button", { name: "Model" }).click();
  await page.getByLabel("Raw hold value").fill("91");
  await page.getByTestId("step-forward").click();

  await page.getByRole("button", { name: "Wire" }).click();
  await expect(page.getByRole("heading", { name: "DDP Matrix" })).toBeVisible();
  await expect(page.locator(".packet-metrics b").nth(3)).not.toHaveText("0");

  await page.getByRole("button", { name: "Proof" }).click();
  await page.getByLabel("Search capability").fill("DDP bytes");
  await expect(page.locator(".capability")).toHaveCount(1);
  await page.locator(".capability > button").click();
  await expect(page.getByRole("link", { name: "#44", exact: true })).toBeVisible();
  const sourceLink = await page
    .getByRole("link", { name: "#44", exact: true })
    .boundingBox();
  expect(sourceLink.width).toBeGreaterThanOrEqual(44);
  expect(sourceLink.height).toBeGreaterThanOrEqual(44);

  await page.screenshot({ path: testInfo.outputPath("proof-wire.png"), fullPage: true });

  await page.getByRole("button", { name: "History" }).click();
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export state" }).click();
  const download = await downloadPromise;
  const filePath = await download.path();
  await page.locator('input[type="file"]').setInputFiles(filePath);
  await expect(page.getByTestId("toast")).toHaveText("Lab snapshot imported.");
  expect(page.__labErrors).toEqual([]);
});

test("mobile shell keeps time travel visible without horizontal page overflow", async ({
  page,
}, testInfo) => {
  const metrics = await page.evaluate(() => ({
    client: document.documentElement.clientWidth,
    scroll: document.documentElement.scrollWidth,
    dock: getComputedStyle(
      document.querySelector(".transport-dock"),
    ).position,
  }));
  expect(metrics.scroll).toBeLessThanOrEqual(metrics.client + 1);
  expect(metrics.dock).toBe("fixed");
  await expect(page.getByTestId("play-pause")).toBeInViewport();
  await page.screenshot({ path: testInfo.outputPath("mobile-layout.png"), fullPage: true });
});

test("clock, recording, effects, scripts and cutover expose their controls", async ({
  page,
}, testInfo) => {
  await page.getByRole("textbox", { name: "Timecode" }).fill("00:00:10:00");
  await page.getByRole("button", { name: "Jump" }).click();
  await expect(page.locator(".transport-meta strong").first()).toHaveText(
    "00:00:10:00",
  );
  await page.getByRole("button", { name: "Model" }).click();
  await expect(page.getByRole("heading", { name: "One channel space" })).toBeVisible();
  await page.getByRole("button", { name: "Run" }).click();
  await page.getByLabel("Feed").selectOption("audio");
  await page.getByRole("button", { name: "Inject locked" }).click();
  await expect(page.locator(".feed-state")).toHaveText("locked");

  const recordCard = page.locator(".record-card");
  await recordCard.getByRole("button", { name: "Record", exact: true }).click();
  await page.getByLabel("Master level").fill("128");
  await recordCard.getByRole("button", { name: "Stop", exact: true }).click();
  await recordCard.getByRole("button", { name: "Replay", exact: true }).click();
  await page.getByTestId("step-forward").click();

  await page.getByRole("button", { name: "Build" }).click();
  await page.getByRole("tab", { name: "matrix" }).click();
  await page.getByLabel("Pattern").selectOption("sparkle");
  await expect(page.getByLabel("Density")).toBeVisible();
  await expect(page.getByLabel("Seed")).toBeVisible();
  await page.getByRole("tab", { name: "scripts" }).click();
  await expect(page.getByRole("heading", { name: "Counted Show" })).toBeVisible();

  await page.getByRole("button", { name: "Wire" }).click();
  const begin = page.getByRole("button", { name: "Begin", exact: true });
  const beginBox = await begin.boundingBox();
  expect(beginBox.width).toBeGreaterThanOrEqual(48);
  expect(beginBox.height).toBeGreaterThanOrEqual(48);
  await begin.click();
  await expect(page.locator(".cutover-events > span")).toContainText("Preparing");
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(page.locator(".cutover-events > span")).toContainText("Published");

  await page.screenshot({ path: testInfo.outputPath("mechanics.png"), fullPage: true });
  expect(page.__labErrors).toEqual([]);
});
