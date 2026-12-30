import type { Page } from "@playwright/test";
import { query, request, send } from "../api";
import { type Lit, litAt } from "../delta";
import { drag, expectWhole, middleOf, openDesk, widgetOf, WINDOWS } from "../desk";
import { expect, test } from "../engine";
import { pixelsAt } from "../layout";
import { afterEngine, settled } from "../settled";

const OUTPUT = 12;
/** The Mover of the garage rig. */
const MOVER = 1;

// By hand from the show file: the Mover is at 1/1 with 23 channels. Its dimmers are the channels 6 and 14, so 1/6 and 1/14. Its Color macro is the channel 21, so 1/21:
// it rests in the middle of its range "No function", 0 to 10, and this is 5. It is no intensity, so the Grand Master and Blackout do not change it. Each other channel of universe 1 rests at 0.
const REST: Lit = { "1/21": 5 };
const FULL: Lit = { "1/6": 255, "1/14": 255, "1/21": 5 };
/** The Grand Master at 50%: its level is round(50 × 255 / 100) = 128, and 255 × 128 / 255 = 128. */
const HALF: Lit = { "1/6": 128, "1/14": 128, "1/21": 5 };

/** The widgets of the dock that comes with the desk in this slice. The operator cannot remove the first 3. */
const DOCK = ["Blackout", "Grand Master", "Release", "State of the rig"];
/** What Release says at a press while it is off. */
const NOTHING_HELD = "The programmer holds no value";
/** What a widget shows after a fault in it, and its button. */
const STOPPED = "This widget stopped. The others and the output work.";
const AGAIN = "Show it again";
/** The colour `--danger` of the line around the window. */
const RED = [255, 74, 61];

/**
 * What another client stored as the screen "Dock". `dock`: the desk shows its own dock in place of a text that it cannot read. A dock that it can read and that has no widgets
 * shows only the 3 widgets that the operator cannot remove. The desk never changes a stored text.
 */
const STORED: Array<{ data: string; own: boolean; why: string }> = [
  { data: '{"dock":1,"widgets":5}', own: true, why: "a dock whose widgets are no list" },
  { data: '{"dock":1,"columns":48,"rows":2,"widgets":[]}', own: false, why: "a dock with no widgets" },
  { data: "{", own: true, why: "a text that is no JSON" },
];

/** The colours in the middle of the 4 edges of the window, 1 pixel inside. */
function edgesOf(page: Page) {
  const { width, height } = page.viewportSize()!;
  return pixelsAt(page, [[width / 2, 1], [width - 2, height / 2], [width / 2, height - 2], [1, height / 2]]);
}

/** The place of each widget of the dock. */
const placesOf = (page: Page) => Promise.all(DOCK.map((name) => widgetOf(page, name).boundingBox()));

// The dock of the new window. Each widget is a region with its name, and each control has its name alone as its accessible name:
// - region "Blackout" with the button "Blackout" (`aria-pressed`);
// - region "Grand Master" with the slider "Grand Master" (`aria-valuenow` in percent). The slider is as wide as the way from 0 to 100, and the number shows in the widget;
// - region "Release" with the button "Release". While the programmer holds no value it is off (`aria-disabled`), and a press on it shows NOTHING_HELD at 1 place in the window. The words go at the latest when the programmer holds a value again;
// - region "State of the rig".
// While Blackout is on, a line in `--danger` is around the full window.
test("the dock of the new window: Blackout, the Grand Master and Release change the DMX values, also with a stored dock that the desk cannot read, and after a fault in the widget of the Grand Master", async ({ page, engine: ENGINE, network }) => {
  const device = await network.plug("Strip");
  expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: device.address, color: "Rgbw" } }, universes: [1], rate: null } })).toBe("Accepted");
  const expectOutput = (lit: Lit, why: string) => afterEngine(() => litAt(ENGINE, OUTPUT, [1]), why).toEqual({ first: 1, full: true, lit });
  const moverToFull = async () => expect(await send(ENGINE, { SetIntensity: { target: { Fixture: { fixture: MOVER } }, intensity: 65535 } })).toHaveProperty("Grabbed");
  const masterTo = async (level: number) => expect(await send(ENGINE, { SetMaster: { level } })).toBe("Accepted");

  const blackout = widgetOf(page, "Blackout").getByRole("button", { name: "Blackout", exact: true });
  const master = widgetOf(page, "Grand Master").getByRole("slider", { name: "Grand Master", exact: true });
  const release = widgetOf(page, "Release").getByRole("button", { name: "Release", exact: true });

  /** The operator drags the Grand Master to the left by half of its width: from 100 to 50. */
  async function dragMasterToHalf(why: string) {
    await expect(master).toHaveAttribute("aria-valuenow", "100");
    const from = await middleOf(master);
    await drag(page, from, { x: from.x - Math.round((await master.boundingBox())!.width / 2), y: from.y });
    await expect(master).toHaveAttribute("aria-valuenow", "50");
    await expect(widgetOf(page, "Grand Master")).toContainText("50");
    await expectOutput(HALF, why);
  }

  /** A press on Blackout and a second one: dark, with the red line around the window, and then `lit` again. */
  async function pressBlackoutTwice(press: () => Promise<void>, lit: Lit, why: string) {
    await expect(blackout).toHaveAttribute("aria-pressed", "false");
    expect(await edgesOf(page), `${why}: no line before Blackout`).not.toContainEqual(RED);
    await press();
    await expect(blackout).toHaveAttribute("aria-pressed", "true");
    await expectOutput(REST, `${why}: Blackout`);
    expect(await edgesOf(page), `${why}: the red line is at each edge of the window`).toEqual([RED, RED, RED, RED]);
    await press();
    await expect(blackout).toHaveAttribute("aria-pressed", "false");
    await expectOutput(lit, `${why}: the light is back`);
    expect(await edgesOf(page), `${why}: no line after Blackout`).not.toContainEqual(RED);
  }

  /** A press on Release: the programmer holds no value any more. */
  async function pressRelease(why: string) {
    await expect(release).not.toHaveAttribute("aria-disabled", "true");
    await release.click();
    await expect(release).toHaveAttribute("aria-disabled", "true");
    await expectOutput(REST, `${why}: Release`);
  }

  /** The Grand Master, Blackout and Release, one after the other, from the Mover at full. */
  async function expectDockWorks(why: string) {
    await moverToFull();
    await masterTo(255);
    await expectOutput(FULL, `${why}: the Mover at full`);

    // A press with no movement changes nothing. A press by mistake must not make the stage dark.
    const { x, y } = await middleOf(master);
    await page.mouse.click(x, y);
    await expectOutput(FULL, `${why}: a press on the Grand Master`);
    await dragMasterToHalf(`${why}: the Grand Master at 50%`);

    await pressBlackoutTwice(() => blackout.click(), HALF, `${why}, with the mouse`);
    await pressBlackoutTwice(() => page.keyboard.press("Meta+b"), HALF, `${why}, with Command B`);

    // The programmer holds a value until the press on Release, so nothing says before it that there is none.
    await expect(page.getByText(NOTHING_HELD)).toHaveCount(0);
    await pressRelease(why);
    const off = await middleOf(release);
    await page.mouse.click(off.x, off.y);
    await expect(page.getByText(NOTHING_HELD)).toBeVisible();
    await expectOutput(REST, `${why}: a press on Release while it is off`);
  }

  await openDesk(page, ENGINE);
  await expect(page.getByRole("alert")).toHaveCount(0);
  for (const size of WINDOWS) {
    await page.setViewportSize(size);
    await expectWhole(page, DOCK);
    await page.screenshot({ path: `harness/out/b4/desk/dock-${size.width}.png` });
  }
  await page.setViewportSize(WINDOWS[0]);
  await expectDockWorks("the dock that comes with the desk");

  // Another client stores a dock. The desk works with each text, and the text stays as it is in the show.
  const own = await placesOf(page);
  let screen: number | null = null;
  for (const { data, own: isOwn, why } of STORED) {
    const reply = await request(ENGINE, { PutScreen: { screen, name: "Dock", data } });
    expect(reply, why).toEqual({ Screen: { screen: expect.any(Number) } });
    screen = (reply as { Screen: { screen: number } }).Screen.screen;
    await settled(page);
    await expect(widgetOf(page, "State of the rig"), why).toHaveCount(isOwn ? 1 : 0);
    if (isOwn) expect(await placesOf(page), `${why}: each widget is at its place in the dock that comes with the desk`).toEqual(own);
    await expectDockWorks(why);
    await afterEngine(async () => (await query(ENGINE)).screens, `${why}: the stored text`).toEqual([{ id: screen, name: "Dock", data }]);
  }

  // The widget of the Grand Master has a fault at the next change of its level. Only this widget stops.
  await moverToFull();
  await expectOutput(HALF, "the Mover at full, with the Grand Master at 50%");
  await master.evaluate((slider) => {
    slider.setAttribute = () => {
      throw new Error("the slider of the Grand Master fails");
    };
  });
  await masterTo(255);
  await expect(widgetOf(page, "Grand Master").getByText(STOPPED, { exact: true })).toBeVisible();
  await expect(master).toHaveCount(0);
  await expectOutput(FULL, "the output works after the fault in the widget");
  await pressBlackoutTwice(() => blackout.click(), FULL, "after the fault in the widget");
  await pressRelease("after the fault in the widget");
  await widgetOf(page, "Grand Master").getByRole("button", { name: AGAIN, exact: true }).click();
  await expect(widgetOf(page, "Grand Master").getByText(STOPPED, { exact: true })).toHaveCount(0);
  await moverToFull();
  await expectOutput(FULL, "the Mover at full again");
  await dragMasterToHalf("the Grand Master works again");
});
