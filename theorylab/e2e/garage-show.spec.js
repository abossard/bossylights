import { expect, test } from "@playwright/test";

async function openWithClock(page) {
  await page.clock.install({ time: new Date("2026-01-01T00:00:00Z") });
  await page.clock.pauseAt(new Date("2026-01-01T00:01:00Z"));
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Garage show" })).toBeVisible();
}

async function press(button, page) {
  await button.focus();
  await page.keyboard.press("Enter");
}

const redBoost = (page) =>
  page.locator(".garage-lab-pads").getByRole("button", { name: /^Red Boost\b/ });
const stackOutput = (page) => page.getByTestId("stack-output");

test("a live Flash releases to the new cue, and the timeline seeks to the same frame", async ({ page }) => {
  await openWithClock(page);
  const output = stackOutput(page);
  const scrubber = page.getByRole("slider", { name: "Show position" });
  await expect(output).toHaveText("64");
  await expect(page.getByTestId("show-bar")).toHaveText("Bar 1 · Beat 1");

  await press(page.getByRole("button", { name: "Play show" }), page);
  await redBoost(page).focus();
  await page.keyboard.down("Space");
  await expect(output).toHaveText("192");

  await page.clock.runFor(2_100);
  await expect(page.getByTestId("show-bar")).toHaveText("Bar 2 · Beat 1");
  const stack = page.getByTestId("look-stack");
  const cueResult = stack.getByLabel("Build result", { exact: true });
  await expect(stack.getByLabel("Build offered value", { exact: true })).toHaveText("96");
  await expect(cueResult).toHaveText("Overridden");
  await expect(output).toHaveText("192");

  await page.keyboard.up("Space");
  await expect(output).toHaveText("96");
  await expect(cueResult).toHaveText("Winning");
  await press(page.getByRole("button", { name: "Pause show" }), page);
  const playingPosition = await scrubber.inputValue();

  await scrubber.press("Home");
  await expect(output).toHaveText("64");
  await scrubber.fill(playingPosition);
  await expect(output).toHaveText("96");

  await scrubber.fill("599900");
  await press(page.getByRole("button", { name: "Play show" }), page);
  await page.clock.runFor(200);
  await expect(page.getByTestId("show-elapsed")).toHaveText("10:00");
  await expect(page.getByTestId("show-bar")).toHaveText("End · 300 bars");
  await expect(page.getByRole("button", { name: "Play show" })).toBeVisible();
});

test("pad modes distinguish taps, holds and canceled launches", async ({ page }) => {
  await openWithClock(page);
  const pad = redBoost(page);
  const mode = page.getByLabel("Pad mode");
  const output = stackOutput(page);

  await mode.selectOption({ label: "Toggle" });
  await press(pad, page);
  await expect(output).toHaveText("192");
  await press(pad, page);
  await expect(output).toHaveText("64");

  await press(pad, page);
  await expect(output).toHaveText("192");
  await mode.selectOption({ label: "Hybrid" });
  await expect(output).toHaveText("64");
  await pad.focus();
  await page.keyboard.down("Space");
  await page.clock.runFor(349);
  await page.keyboard.up("Space");
  await expect(output).toHaveText("192");
  await press(pad, page);
  await expect(output).toHaveText("64");

  await page.keyboard.down("Space");
  await page.clock.runFor(350);
  await page.keyboard.up("Space");
  await expect(output).toHaveText("64");

  await mode.selectOption({ label: "Flash" });
  await page.getByLabel("Pad launch").selectOption("bar");
  await pad.evaluate((element) => {
    element.scrollIntoView({ block: "center" });
    element.addEventListener("pointerdown", (event) => {
      element.dataset.testPointerId = event.pointerId;
    }, { once: true });
  });
  const { x, y, width, height } = await pad.boundingBox();
  await page.mouse.move(x + width / 2, y + height / 2);
  await page.mouse.down();
  await expect(pad).toContainText("Queued");
  await pad.dispatchEvent("pointercancel", {
    pointerId: Number(await pad.getAttribute("data-test-pointer-id")),
    pointerType: "mouse",
  });
  await page.mouse.up();
  await page.getByRole("slider", { name: "Show position" }).fill("2000");
  await expect(output).toHaveText("96");

  await page.getByLabel("Pad launch").selectOption("now");
  await mode.selectOption({ label: "Toggle" });
  await press(pad, page);
  await expect(output).toHaveText("192");
  await press(page.getByRole("button", { name: "Simulation bench" }), page);
  await press(page.getByRole("button", { name: "Garage", exact: true }), page);
  await expect(output).toHaveText("96");
});

test("a look edit changes actual garage pixels without hiding show transport", async ({ baseURL, page }, testInfo) => {
  const activate = (locator) =>
    testInfo.project.use.hasTouch ? locator.tap() : locator.click();
  const foreignOrigins = [];
  const pageErrors = [];
  const labHost = new URL(baseURL).host;
  function checkOrigin(address) {
    const url = new URL(address);
    if (["http:", "https:", "ws:", "wss:"].includes(url.protocol) && url.host !== labHost) {
      foreignOrigins.push(url.origin);
    }
  }
  page.on("request", (request) => checkOrigin(request.url()));
  page.on("websocket", (socket) => checkOrigin(socket.url()));
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.goto("/");

  const canvas = page.getByTestId("garage-canvas");
  await expect(stackOutput(page)).toHaveText("64");
  await expect(canvas).toBeVisible();
  expect((await canvas.boundingBox()).height).toBeLessThan(300);
  expect(await canvas.evaluate((element) => !!element.getContext("webgl2"))).toBe(true);
  await expect(canvas).toHaveAttribute("data-sample-channel", "512");
  await expect(canvas).toHaveAttribute("data-sample-rgbw", /^64,/);
  const before = await readGarageSample(canvas);
  const renderedFrame = Number(await canvas.getAttribute("data-render-frame"));
  const stack = page.getByTestId("look-stack");
  const warmup = stack.locator('[data-look-name="Warmup"]');
  await activate(warmup.getByTestId("look-stack-edit-toggle"));
  await stack.getByLabel("Look value", { exact: true }).fill("240");
  await expect(stackOutput(page)).toHaveText("240");
  await expect(canvas).toHaveAttribute("data-sample-rgbw", /^240,/);
  await expect
    .poll(async () => Number(await canvas.getAttribute("data-render-frame")))
    .toBeGreaterThan(renderedFrame);
  const after = await readGarageSample(canvas);

  expect(
    changedRedPixels(before, after),
    "the WebGL canvas should show a red-dominant change near its Row 1 sample",
  ).toBeGreaterThan(3);

  const blackout = page.getByRole("button", { name: "Blackout", exact: true });
  await activate(blackout);
  await expect(stackOutput(page)).toHaveText("0");
  await expect(stack.getByText("Blackout", { exact: true })).toBeVisible();
  await activate(blackout);
  await expect(stackOutput(page)).toHaveText("240");

  await activate(warmup.getByTestId("look-stack-remove-target"));
  await expect(stackOutput(page)).toHaveText("0");
  await activate(stack.getByRole("button", { name: "Target this attribute" }));
  await stack.getByLabel("Look value", { exact: true }).fill("128");
  await expect(stackOutput(page)).toHaveText("128");
  const pixel = stack.getByLabel("Pixel", { exact: true });
  await pixel.selectOption({ label: "2" });
  await expect(stackOutput(page)).toHaveText("64");

  const preview = page.getByText("Garage preview", { exact: true });
  await activate(preview);
  await expect(canvas).toBeHidden();
  const transport = page.getByRole("button", { name: "Play show" });
  await activate(transport);
  await expect(page.getByRole("button", { name: "Pause show" })).toBeVisible();
  await activate(page.getByRole("button", { name: "Pause show" }));
  await activate(preview);
  await expect(canvas).toBeVisible();
  expect(await page.evaluate(() =>
    document.documentElement.scrollWidth - document.documentElement.clientWidth,
  )).toBeLessThanOrEqual(1);
  expect(foreignOrigins).toEqual([]);
  expect(pageErrors).toEqual([]);
});

async function readGarageSample(canvas) {
  return canvas.evaluate((element) => {
    const gl = element.getContext("webgl2");
    if (!gl) throw new Error("Garage canvas lost its WebGL2 context");
    const width = 16;
    const height = 16;
    const x = Number(element.dataset.sampleCanvasX) - 8;
    const y = element.height - Number(element.dataset.sampleCanvasY) - 8;
    const rgba = new Uint8Array(width * height * 4);
    gl.finish();
    gl.readPixels(x, y, width, height, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
    const error = gl.getError();
    if (error !== gl.NO_ERROR) throw new Error(`WebGL readPixels failed: ${error}`);
    return { rgba: Array.from(rgba), width, height, x, y };
  });
}

function changedRedPixels(before, after) {
  if (
    before.width !== after.width ||
    before.height !== after.height ||
    before.x !== after.x ||
    before.y !== after.y ||
    before.rgba.length !== after.rgba.length
  ) {
    throw new Error("The garage framebuffer sample changed during the edit");
  }
  let count = 0;
  for (let index = 0; index < before.rgba.length; index += 4) {
    const red = after.rgba[index] - before.rgba[index];
    const green = after.rgba[index + 1] - before.rgba[index + 1];
    const blue = after.rgba[index + 2] - before.rgba[index + 2];
    if (red >= 12 && red >= 2 * Math.max(1, green, blue)) count += 1;
  }
  return count;
}
