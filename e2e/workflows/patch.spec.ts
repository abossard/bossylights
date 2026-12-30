import type { Locator, Page } from "@playwright/test";
import { send } from "../api";
import { nameOf, recordCommands, sentBy } from "../commands";
import { type Lit, litAt } from "../delta";
import { actionOf, drag, expectWhole, lineOf, middleOf, openDesk, spotOf, widgetOf, WINDOWS } from "../desk";
import { expect, test } from "../engine";
import { afterEngine, afterTransitions, settled } from "../settled";

const OUTPUT = 12;
/** The UV wash of the garage rig. */
const UV_WASH = 3;
const FULL = 65535;

// By hand from the show file: the UV wash is at 1/27 in its mode with 4 channels, and its dimmer is the first one. Its other channels rest at 0. So at full intensity it gives 255 at its address and nothing beside it.
// The Color macro of the Mover rests at 5 at 1/21. The Strobe has 7 channels from 1/81 on, so 1/81 to 1/87. The channels from 1/88 on are free.
/** The output with the UV wash at full at `address` of universe 1, or with no light from it. */
const outputWith = (address?: number): Lit => ({ "1/21": 5, ...(address === undefined ? {} : { [`1/${address}`]: 255 }) });

/** The colour `--danger` of a ghost that cannot go there. */
const RED = "rgb(255, 74, 61)";

/** The widgets that the operator sees: the DMX map in the layout Patch, and the dock. */
const WIDGETS = ["DMX map", "Actions", "Blackout", "Undo and Redo", "State of the rig", "Release", "Grand Master"];

/** The block of the UV wash at `address` of universe 1 in the DMX map. */
const blockAt = (page: Page, address: number) => widgetOf(page, "DMX map").getByRole("option", { name: `UV wash, 1/${address}, 4 channels`, exact: true });

/** The ghost of the UV wash in the DMX map: the place where it would go. */
const ghostOf = (page: Page) => widgetOf(page, "DMX map").getByRole("note", { name: "UV wash", exact: true });

/** `part` covers the 4 channels from `address` on in the DMX map, and not the channel before them or after them. */
async function expectCovers(page: Page, part: Locator, address: number, why: string) {
  const spots = await Promise.all([address - 1, address, address + 3, address + 4].map((each) => spotOf(page, 1, each)));
  const { x, y, width, height } = (await part.boundingBox())!;
  expect(spots.map((spot) => spot.x >= x && spot.x <= x + width && spot.y >= y && spot.y <= y + height), why).toEqual([false, true, true, false]);
}

/** The colours of the edge of `part`. */
const edgeOf = (part: Locator) =>
  part.evaluate((element) => {
    const { borderTopColor, outlineColor } = getComputedStyle(element);
    return [borderTopColor, outlineColor];
  });

// The DMX map of the new window, in the layout that shows at the start. Each widget is a region with its name:
// - region "DMX map" with the group "Universe 1" for the area of its 512 channels, 64 in a line. A fixture in it is an option with the name "UV wash, 1/27, 4 channels" and `aria-selected`;
// - while the operator holds the fixture, and after a drop that the engine refused, the note "UV wash" is the ghost. It covers the channels where the fixture would go. After a refusal it has the reason as its text, and its edge is `--danger`;
// - region "Actions", the line of actions, with the buttons "Move" and "Remove". An action that is off has `aria-disabled`. Move has `aria-pressed` while it waits for a press on the map;
// - region "Undo and Redo" with the button "Undo".
test("move the UV wash on the DMX map with a drag, or with Move and a press: the light follows to the new address, used channels and a press on Escape change nothing, Undo brings it back, and Remove takes it out of the show", async ({ page, engine: ENGINE, network }) => {
  const device = await network.plug("Strip");
  expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: device.address, color: "Rgbw" } }, universes: [1], rate: null } })).toBe("Accepted");
  const uvWashToFull = async () => expect(await send(ENGINE, { SetIntensity: { target: { Fixture: { fixture: UV_WASH } }, intensity: FULL } })).toHaveProperty("Grabbed");
  const expectOutput = (lit: Lit, why: string) => afterEngine(() => litAt(ENGINE, OUTPUT, [1]), why).toEqual({ first: 1, full: true, lit });
  /** The names of the commands that the page sends for `act`. */
  const commandsFor = async (act: () => Promise<void>) =>
    (await sentBy(page, async () => {
      await act();
      await settled(page);
    })).map(nameOf);
  /** The UV wash is at `address`, on the map and at the output. */
  const expectAt = async (address: number, why: string) => {
    await expect(blockAt(page, address), why).toHaveCount(1);
    await expectCovers(page, blockAt(page, address), address, why);
    await expectOutput(outputWith(address), why);
  };
  const pressSpot = async (address: number) => {
    const { x, y } = await spotOf(page, 1, address);
    await page.mouse.click(x, y);
  };
  const dragSpots = async (from: number, to: number, held?: () => Promise<void>) => drag(page, await spotOf(page, 1, from), await spotOf(page, 1, to), held);
  const pressUndo = () => widgetOf(page, "Undo and Redo").getByRole("button", { name: "Undo", exact: true }).click();

  await uvWashToFull();
  await openDesk(page, ENGINE);
  await recordCommands(page);
  await expectAt(27, "at the start");

  // 1. No fixture is selected: Move and Remove are off, and a press on one says why. The key of Move says the same.
  for (const name of ["Move", "Remove"]) {
    await expect(actionOf(page, name)).toHaveAttribute("aria-disabled", "true");
    const { x, y } = await middleOf(actionOf(page, name));
    await page.mouse.click(x, y);
    await expect(lineOf(page)).toContainText(`${name}: Select a fixture`);
  }
  await page.keyboard.press("m");
  await expect(lineOf(page)).toContainText("Move: Select a fixture");

  // 2. A drag of the first channel. One drag is one change of the show.
  expect(await commandsFor(() => dragSpots(27, 100, async () => {
    await expect(ghostOf(page)).toHaveCount(1);
    await expectCovers(page, ghostOf(page), 100, "the ghost while the operator holds the UV wash");
    await afterTransitions(page, () => edgeOf(ghostOf(page)), "the ghost on free channels").not.toContain(RED);
    await expectOutput(outputWith(27), "the light stays until the drop");
  }))).toEqual(["Move"]);
  await expectAt(100, "after the drag to 1/100");
  await expect(ghostOf(page)).toHaveCount(0);
  await expect(blockAt(page, 100)).toHaveAttribute("aria-selected", "true");
  await expect(lineOf(page)).toContainText("UV wash");
  for (const name of ["Move", "Remove"]) await expect(actionOf(page, name)).not.toHaveAttribute("aria-disabled", "true");
  await pressUndo();
  await expectAt(27, "after Undo");

  // 3. A drag of the third channel, 1/29, to 1/102: the fixture keeps its place under the pointer, so its first channel goes to 1/100.
  await dragSpots(29, 102);
  await expectAt(100, "after the drag of the third channel to 1/102");
  await pressUndo();
  await expectAt(27, "after the second Undo");

  // 4. The Strobe uses 1/83. The engine refuses the drop, and the desk says why at the ghost and in the line of actions.
  await dragSpots(27, 83);
  await expect(ghostOf(page)).toContainText("Strobe uses these channels");
  await expect(lineOf(page)).toContainText("Strobe uses these channels");
  await expectCovers(page, ghostOf(page), 83, "the ghost after the drop");
  await afterTransitions(page, () => edgeOf(ghostOf(page)), "the ghost on used channels").toContain(RED);
  await expectAt(27, "after the drop on the Strobe");

  // 5. Escape before the end of the drag, and a drop on the dock: the page sends nothing.
  expect(await commandsFor(() => dragSpots(27, 200, async () => {
    await expect(ghostOf(page)).toHaveCount(1);
    await page.keyboard.press("Escape");
    await expect(ghostOf(page)).toHaveCount(0);
  }))).toEqual([]);
  await expectAt(27, "after Escape");
  expect(await commandsFor(async () => drag(page, await spotOf(page, 1, 27), await middleOf(widgetOf(page, "Blackout"))))).toEqual([]);
  await expect(lineOf(page)).toContainText("A fixture goes on the DMX map");
  await expect(ghostOf(page)).toHaveCount(0);
  await expectAt(27, "after the drop on the dock");

  // 6. The key of Move, then a press on a free channel. On used channels Move says why, and it waits for the next press until Escape.
  await pressSpot(27);
  await expect(blockAt(page, 27)).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("m");
  await expect(actionOf(page, "Move")).toHaveAttribute("aria-pressed", "true");
  await pressSpot(200);
  await expectAt(200, "after Move and a press on 1/200");
  await expect(actionOf(page, "Move")).not.toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("m");
  await pressSpot(83);
  await expect(lineOf(page)).toContainText("Strobe uses these channels");
  await expect(actionOf(page, "Move")).toHaveAttribute("aria-pressed", "true");
  await expectAt(200, "after Move and a press on the Strobe");
  await page.keyboard.press("Escape");
  await expect(actionOf(page, "Move")).not.toHaveAttribute("aria-pressed", "true");
  await expect(ghostOf(page)).toHaveCount(0);
  // Move waits no more, so a press on free channels moves nothing. It selects nothing.
  expect(await commandsFor(() => pressSpot(250))).toEqual([]);
  await expect(blockAt(page, 200)).toHaveAttribute("aria-selected", "false");
  await expectAt(200, "after Escape and a press on 1/250");

  // 7. No cue stack uses the UV wash, so 1 press on Remove removes it. Undo brings the fixture back, but not the value that the programmer held for it.
  await pressSpot(200);
  expect(await commandsFor(() => actionOf(page, "Remove").click())).toEqual(["Unpatch"]);
  await expect(blockAt(page, 200)).toHaveCount(0);
  await expectOutput(outputWith(), "after Remove");
  await pressUndo();
  await expect(blockAt(page, 200)).toHaveCount(1);
  await expectOutput(outputWith(), "after Undo of Remove");

  // 8. Another client moves the fixture while the operator holds it: the hand is empty, and the end of the drag sends nothing.
  await uvWashToFull();
  await expectAt(200, "at full again");
  expect(await commandsFor(() => dragSpots(200, 250, async () => {
    await expect(ghostOf(page)).toHaveCount(1);
    expect(await send(ENGINE, { Move: { fixtures: [UV_WASH], at: { universe: 1, address: 300 } } })).toBe("Accepted");
    await expect(blockAt(page, 300)).toHaveCount(1);
    await expect(ghostOf(page)).toHaveCount(0);
  }))).toEqual([]);
  await expectAt(300, "after the move of the other client");

  // 9. The windows: the block is in view, and nothing is cut.
  await dragSpots(300, 100);
  for (const size of WINDOWS) {
    await page.setViewportSize(size);
    await expectWhole(page, WIDGETS);
    await expect(blockAt(page, 100)).toBeInViewport({ ratio: 1 });
    await expectAt(100, `the window with a width of ${size.width}`);
    await page.screenshot({ path: `harness/out/b4/desk/patch-${size.width}.png` });
  }
});
