import { expect, test } from "@playwright/test";

async function openWithClock(page) {
  await page.clock.install({ time: new Date("2026-01-01T00:00:00Z") });
  await page.clock.pauseAt(new Date("2026-01-01T00:01:00Z"));
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Theory Lab" })).toBeVisible();
}

async function press(button, page) {
  await button.focus();
  await page.keyboard.press("Enter");
}

const redBoost = (page) =>
  page.locator(".lab-pads").getByRole("button", { name: /^Red Boost\b/ });
const workspace = (page, name) => page.getByRole("tab", { name, exact: true });
const stackOutput = (page) => page.getByTestId("stack-output");
const canvas = (page) => page.getByTestId("garage-canvas");
const rowOneRed = (red) => new RegExp(`^${red},`);
const activator = (testInfo) => (locator) =>
  testInfo.project.use.hasTouch ? locator.tap() : locator.click();

function watchForeignOrigins(page, baseURL) {
  const foreignOrigins = [];
  const labHost = new URL(baseURL).host;
  function checkOrigin(address) {
    const url = new URL(address);
    if (["http:", "https:", "ws:", "wss:"].includes(url.protocol) && url.host !== labHost) {
      foreignOrigins.push(url.origin);
    }
  }
  page.on("request", (request) => checkOrigin(request.url()));
  page.on("websocket", (socket) => checkOrigin(socket.url()));
  return foreignOrigins;
}

test("a live Flash releases to the new cue, and the timeline seeks to the same frame", async ({ page }) => {
  await openWithClock(page);
  const garage = canvas(page);
  const scrubber = page.getByRole("slider", { name: "Show position" });
  await expect(page.getByTestId("show-bar")).toHaveText("Bar 1 · Beat 1");
  const startBytes = await garage.getAttribute("data-sample-rgbw");

  const secondCue = page.getByRole("group", { name: "Jump to cue" }).getByRole("button").nth(1);
  const cueName = await secondCue.textContent();
  await press(secondCue, page);
  await scrubber.press("ArrowLeft");
  await expect(secondCue).not.toHaveAttribute("aria-current", "step");

  await press(page.getByRole("button", { name: "Play show" }), page);
  await redBoost(page).focus();
  await page.keyboard.down("Space");
  await expect(garage).toHaveAttribute("data-sample-rgbw", rowOneRed(192));

  await page.clock.runFor(1_000);
  await expect(secondCue).toHaveAttribute("aria-current", "step");
  await expect(garage).toHaveAttribute("data-sample-rgbw", rowOneRed(192));

  await page.keyboard.up("Space");
  await expect(garage).not.toHaveAttribute("data-sample-rgbw", rowOneRed(192));
  await press(page.getByRole("button", { name: "Pause show" }), page);
  const releasedBytes = await garage.getAttribute("data-sample-rgbw");
  const releasedRed = releasedBytes.split(",")[0];
  const playingPosition = await scrubber.inputValue();
  await press(workspace(page, "Look stack"), page);
  const stack = page.getByTestId("look-stack");
  await expect(stackOutput(page)).toHaveText(releasedRed);
  await expect(stack.getByLabel(`${cueName} offered value`, { exact: true })).toHaveText(releasedRed);
  await expect(stack.getByLabel(`${cueName} result`, { exact: true })).toHaveText("Winning");
  await press(workspace(page, "Stage"), page);

  await scrubber.press("Home");
  await expect(garage).toHaveAttribute("data-sample-rgbw", startBytes);
  await scrubber.fill(playingPosition);
  await expect(garage).toHaveAttribute("data-sample-rgbw", releasedBytes);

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
  const padState = page.locator(".lab-pad").filter({ has: page.getByRole("button", { name: /^Red Boost\b/ }) });
  const mode = (name) =>
    page.getByRole("radiogroup", { name: "Pad mode" }).getByRole("radio", { name });
  const launch = (name) =>
    page.getByRole("radiogroup", { name: "Pad launch" }).getByRole("radio", { name });
  const sample = canvas(page);
  const showBytes = await sample.getAttribute("data-sample-rgbw");

  await mode("Toggle").click();
  await press(pad, page);
  await expect(sample).toHaveAttribute("data-sample-rgbw", rowOneRed(192));
  await press(pad, page);
  await expect(sample).toHaveAttribute("data-sample-rgbw", showBytes);

  await press(pad, page);
  await expect(sample).toHaveAttribute("data-sample-rgbw", rowOneRed(192));
  await mode("Hybrid").click();
  await expect(sample).toHaveAttribute("data-sample-rgbw", showBytes);
  await pad.focus();
  await page.keyboard.down("Space");
  await page.clock.runFor(349);
  await page.keyboard.up("Space");
  await expect(sample).toHaveAttribute("data-sample-rgbw", rowOneRed(192));
  await press(pad, page);
  await expect(sample).toHaveAttribute("data-sample-rgbw", showBytes);

  await page.keyboard.down("Space");
  await page.clock.runFor(350);
  await page.keyboard.up("Space");
  await expect(sample).toHaveAttribute("data-sample-rgbw", showBytes);

  await mode("Flash").click();
  await launch("Bar").click();
  await pad.evaluate((element) => {
    element.scrollIntoView({ block: "center" });
    element.addEventListener("pointerdown", (event) => {
      element.dataset.testPointerId = event.pointerId;
    }, { once: true });
  });
  const { x, y, width, height } = await pad.boundingBox();
  await page.mouse.move(x + width / 2, y + height / 2);
  await page.mouse.down();
  await expect(padState).toHaveAttribute("data-state", "queued");
  await pad.dispatchEvent("pointercancel", {
    pointerId: Number(await pad.getAttribute("data-test-pointer-id")),
    pointerType: "mouse",
  });
  await page.mouse.up();
  await expect(padState).toHaveAttribute("data-state", "ready");
  await page.getByRole("slider", { name: "Show position" }).fill("2000");
  await expect(sample).not.toHaveAttribute("data-sample-rgbw", rowOneRed(192));
  const barTwoBytes = await sample.getAttribute("data-sample-rgbw");

  await launch("Now").click();
  await mode("Toggle").click();
  await press(pad, page);
  await expect(padState).toHaveAttribute("data-state", "latched");
  await expect(sample).toHaveAttribute("data-sample-rgbw", rowOneRed(192));
  await press(workspace(page, "Bench"), page);
  await press(workspace(page, "Stage"), page);
  await expect(sample).toHaveAttribute("data-sample-rgbw", barTwoBytes);
});

test("a look edit changes the LED Matrix line 1 bytes without hiding show transport", async ({ baseURL, page }, testInfo) => {
  const activate = activator(testInfo);
  const foreignOrigins = watchForeignOrigins(page, baseURL);
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.goto("/");

  const garage = canvas(page);
  await expect(garage).toBeVisible();
  expect(await garage.evaluate((element) => !!element.getContext("webgl2"))).toBe(true);
  await expect(garage).toHaveAttribute("data-source", "lab");
  await expect(garage).toHaveAttribute("data-sample-channel", "512");
  await page.getByRole("slider", { name: "Show position" }).fill("40000");
  await expect(garage).not.toHaveAttribute("data-sample-rgbw", rowOneRed(0));
  const showBytes = await garage.getAttribute("data-sample-rgbw");
  const showRed = showBytes.split(",")[0];
  const renderedFrame = Number(await garage.getAttribute("data-render-frame"));

  await activate(workspace(page, "Look stack"));
  const stack = page.getByTestId("look-stack");
  await expect(stackOutput(page)).toHaveText(showRed);
  const blackout = page.getByRole("button", { name: "Blackout", exact: true });
  await activate(blackout);
  await expect(stackOutput(page)).toHaveText("0");
  await expect(garage).toHaveAttribute("data-sample-rgbw", rowOneRed(0));
  await expect(stack.getByText("Blackout", { exact: true })).toBeVisible();
  await activate(blackout);
  await expect(stackOutput(page)).toHaveText(showRed);

  await activate(stack.getByRole("button", { name: "Target this attribute" }));
  await expect(stack.getByRole("combobox", { name: /Step look/ })).toContainText("Red Boost");
  const lookValue = stack.getByLabel("Look value", { exact: true });
  await lookValue.fill("240");
  await expect(lookValue).toHaveValue("240");
  await expect(stackOutput(page)).toHaveText(showRed);
  await stack.getByLabel("Pixel", { exact: true }).selectOption({ label: "2" });
  await activate(stack.getByRole("button", { name: "Target this attribute" }));
  await expect(lookValue).toHaveValue("192");

  await activate(workspace(page, "Stage"));
  await activate(page.getByRole("radiogroup", { name: "Pad mode" }).getByRole("radio", { name: "Toggle" }));
  await activate(redBoost(page));
  await expect(garage).toHaveAttribute("data-sample-rgbw", rowOneRed(240));
  await expect
    .poll(async () => Number(await garage.getAttribute("data-render-frame")))
    .toBeGreaterThan(renderedFrame);

  await activate(workspace(page, "Look stack"));
  const transport = page.getByRole("button", { name: "Play show" });
  await activate(transport);
  await expect(page.getByRole("button", { name: "Pause show" })).toBeVisible();
  await activate(page.getByRole("button", { name: "Pause show" }));
  await expect(garage).toBeVisible();
  expect(await page.evaluate(() =>
    document.documentElement.scrollWidth - document.documentElement.clientWidth,
  )).toBeLessThanOrEqual(1);
  expect(foreignOrigins).toEqual([]);
  expect(pageErrors).toEqual([]);
});

test("a desk frame reaches the stage through the desk page socket", async ({ baseURL, page }, testInfo) => {
  const activate = activator(testInfo);
  const foreignOrigins = watchForeignOrigins(page, baseURL);
  await page.goto("/");

  await activate(workspace(page, "Desk"));
  await activate(page.getByRole("button", { name: /^Play Fable\b/ }));
  const iframe = page.locator('iframe[title="Fable desk"]');
  await expect(iframe).toBeVisible();
  const desk = await (await iframe.elementHandle()).contentFrame();
  await desk.waitForLoadState("load");
  await desk.evaluate(() => new Promise((resolve) => {
    const socket = new WebSocket("ws://127.0.0.1:7477/dmx");
    socket.onopen = () => {
      socket.send(JSON.stringify({
        type: "frame",
        source: "fable",
        universe: 2,
        data: [200, 0, 0, 0, ...new Array(508).fill(0)],
      }));
      resolve();
    };
  }));

  await expect(canvas(page)).toHaveAttribute("data-source", "fable");
  await expect(canvas(page)).toHaveAttribute("data-sample-rgbw", "200,0,0,0");
  expect(foreignOrigins).toEqual([]);
});

for (const [phrase, atMs, gobo] of [
  ["Sodium", "40000", "Others/gobo00027.svg"],
  ["Afterglow", "480000", "Robe/gobo00036.svg"],
]) {
  test(`the spot loads its gobo image in ${phrase}`, async ({ page }) => {
    await openWithClock(page);
    const loaded = page.waitForResponse((response) =>
      response.url().endsWith(`/gobos/${gobo}`) && response.ok(),
    );
    await page.getByRole("slider", { name: "Show position" }).fill(atMs);
    await page.clock.runFor(2000);
    await loaded;
  });
}
