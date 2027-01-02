import type { Locator, Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { query, request, send } from "../api";
import { nameOf, recordCommands, sentBy } from "../commands";
import { type Lit, litAt } from "../delta";
import { actionOf, drag, expectFrame, expectFrameIn, expectNoFrame, expectWhole, lineOf, middleOf, openDesk, showLayout, spotOf, widgetOf, WINDOWS } from "../desk";
import { expect, test } from "../engine";
import { afterEngine, afterFile, afterTransitions, fitted, settled } from "../settled";

const OUTPUT = 12;
/** The UV wash of the garage rig. */
const UV_WASH = 3;
const FULL = 65535;

// By hand from the show file: the UV wash is at 1/27 in its mode with 4 channels, and its dimmer is the first one. Its other channels rest at 0. So at full intensity it gives 255 at its address and nothing beside it.
// The Color macro of the Mover rests at 5 at 1/21. The Strobe has 7 channels from 1/81 on, so 1/81 to 1/87. The channels from 1/88 on are free.
/** Pan and tilt of the Mover and of the Ball in the middle, and the Color macro of the Mover. */
const AT_REST: Lit = { "1/1": 128, "1/3": 128, "1/21": 5, "1/31": 128, "1/33": 96 };
/** The same after the Mover has the mode with 16 channels. */
const MODE_16: Lit = { "1/1": 128, "1/2": 128, "1/31": 128, "1/33": 96 };
/** The output with the UV wash at full at `address` of universe 1, or with intensity 0. */
const outputWith = (address?: number): Lit => ({ ...AT_REST, ...(address === undefined ? {} : { [`1/${address}`]: 255 }) });

/** The colour `--danger` of a ghost that cannot go there. */
const RED = "rgb(255, 74, 61)";

/** The widgets that the operator sees: the fixture library, the DMX map and Fixture details in the layout Patch, and the dock. */
const WIDGETS = ["Fixture library", "DMX map", "Fixture details", "Actions", "Blackout", "Undo and Redo", "State of the rig", "Release", "Grand Master"];

/** The block of the fixture `name` with `channels` channels at `address` of universe 1 in the DMX map. */
const blockOf = (page: Page, name: string, address: number, channels: number) =>
  widgetOf(page, "DMX map").getByRole("option", { name: `${name}, 1/${address}, ${channels} ${channels === 1 ? "channel" : "channels"}`, exact: true });
/** The block of the UV wash. */
const blockAt = (page: Page, address: number) => blockOf(page, "UV wash", address, 4);

/** The ghost of the fixture or the type `name` in the DMX map: the place where it would go. */
const ghostOf = (page: Page, name = "UV wash") => widgetOf(page, "DMX map").getByRole("note", { name, exact: true });

/** `part` covers the `channels` channels from `address` on in the DMX map, and not the channel before them or after them. */
async function expectCovers(page: Page, part: Locator, address: number, why: string, channels = 4) {
  const spots = await Promise.all([address - 1, address, address + channels - 1, address + channels].map((each) => spotOf(page, 1, each)));
  const { x, y, width, height } = (await part.boundingBox())!;
  expect(spots.map((spot) => spot.x >= x && spot.x <= x + width && spot.y >= y && spot.y <= y + height), why).toEqual([false, true, true, false]);
}

/** The fixture type of the tests: a dimmer pack with 6 dimmers. Its mode with 6 channels is the first one, and its mode with 1 channel is the second one. Each channel is a dimmer that rests at 0. */
const DIMMER = "Analogue Dimmer 6Ch";

/** The widget Fixture details, at the right of the DMX map. */
const detailsOf = (page: Page) => widgetOf(page, "Fixture details");

/** The option `option` of the choice `label` in `part`: a radio button in a radio group. */
const choiceOf = (part: Locator, label: string, option: string) => part.getByRole("radiogroup", { name: label, exact: true }).getByRole("radio", { name: option, exact: true });

/** The controls of the fixture library, and those that the line of actions has for a new fixture. */
function libraryOf(page: Page) {
  const library = widgetOf(page, "Fixture library");
  return {
    library,
    search: library.getByRole("searchbox", { name: "Search the library", exact: true }),
    types: library.getByRole("option"),
    typeOf: (maker: string, model: string) => library.getByRole("option", { name: `${maker} ${model}`, exact: true }),
    quantity: lineOf(page).getByRole("textbox", { name: "Quantity", exact: true }),
    /** The choice of the mode, in Fixture details: "6Ch Mode (6)". */
    modeOf: (name: string) => choiceOf(detailsOf(page), "Mode", name),
  };
}

const pressSpotOf = (page: Page) => async (address: number) => {
  const { x, y } = await spotOf(page, 1, address);
  await page.mouse.click(x, y);
};

/** The colours of the edge of `part`. */
const edgeOf = (part: Locator) =>
  part.evaluate((element) => {
    const { borderTopColor, outlineColor } = getComputedStyle(element);
    return [borderTopColor, outlineColor];
  });

/** The columns of the list. In a small window it hides Output first, and then Ch. */
const COLUMNS = ["No.", "Name", "Address", "Type", "Mode", "Ch", "Groups", "Output"];

/** A field of Fixture details, for example "Address". */
const fieldOf = (page: Page, name: string) => detailsOf(page).getByRole("textbox", { name, exact: true });

/** Presses Undo until it takes back 1 change of the patch. The values of the Programmer after this change are steps too. */
async function undoOfPatch(page: Page, engine: string) {
  const patch = async () => JSON.stringify((await query(engine)).patch);
  const before = await patch();
  for (let step = 0; step < 10 && (await patch()) === before; step++) {
    await widgetOf(page, "Undo and Redo").getByRole("button", { name: "Undo", exact: true }).click();
    await settled(page);
  }
}

/** The groups in Fixture details: a button for each group of the show, which is pressed when all selected fixtures are in the group. */
const groupIn = (page: Page, name: string) => detailsOf(page).getByRole("group", { name: "Groups", exact: true }).getByRole("button", { name, exact: true });

/** The DMX map as a list. */
function listOf(page: Page) {
  const map = widgetOf(page, "DMX map");
  const table = map.getByRole("table", { name: "Fixtures", exact: true });
  const rows = table.getByRole("row").filter({ has: page.getByRole("cell") });
  const rowOf = (name: string) => table.getByRole("row").filter({ has: page.getByRole("cell", { name, exact: true }) });
  return {
    map,
    table,
    filter: map.getByRole("searchbox", { name: "Filter the rig", exact: true }),
    /** The rows of the fixtures, without the row of the titles. */
    rows,
    /** The row of the fixture `name`. */
    rowOf,
    show: (view: "Map" | "List") => choiceOf(map, "View", view).click(),
    /** Presses the type of the fixture `name`: a text that no double press opens. */
    press: (name: string, modifiers: Array<"Meta" | "Shift"> = []) => rowOf(name).getByRole("cell").nth(COLUMNS.indexOf("Type")).click({ modifiers }),
    /** Opens the text of the fixture `name` in the column `column` with a double press, and gives its field. */
    open: async (name: string, column: "Name" | "Address") => {
      const cell = rowOf(name).getByRole("cell").nth(COLUMNS.indexOf(column));
      const { x, y, height } = (await cell.boundingBox())!;
      // The text is at the left of its cell, after the colour of the type.
      await page.mouse.dblclick(x + height, y + height / 2);
      return table.getByRole("textbox", { name: column, exact: true });
    },
    /** The list has exactly the fixtures `names`, in this order. */
    expectNames: async (names: string[], why: string) => {
      await expect(rows, why).toHaveCount(names.length);
      await expect(rows, why).toContainText(names);
    },
    /** The title of a column, and the button that sorts the list by it. */
    titleOf: (name: string) => table.getByRole("columnheader", { name, exact: true }),
  };
}

/** Each of `parts` is in the box of `widget`, from its left to its right edge. */
async function expectBeside(parts: Locator, widget: Locator, why: string) {
  const { x, width } = (await widget.boundingBox())!;
  const outside = await parts.evaluateAll((all, [left, right]) => all.filter((part) => part.getBoundingClientRect().left < left! - 0.5 || part.getBoundingClientRect().right > right! + 0.5).map((part) => part.textContent), [x, x + width]);
  expect(outside, why).toEqual([]);
}

// The DMX map of the new window, in the layout that shows at the start. Each widget is a region with its name:
// - region "DMX map" with the group "Universe 1" for the area of its 512 channels, 64 in a line. A fixture in it is an option with the name "UV wash, 1/27, 4 channels" and `aria-selected`;
// - while the operator holds the fixture, and after a drop that the engine refused, the note "UV wash" is the ghost. It covers the channels where the fixture would go. After a refusal it has the reason as its text, and its edge is `--danger`;
// - region "Actions", the line of actions, with the buttons "Move" and "Remove". An action that is off has `aria-disabled`. Move has `aria-pressed` while it waits for a press on the map;
// - region "Undo and Redo" with the button "Undo".
test("move the UV wash on the DMX map with a drag, or with Move and a press: the light follows to the new address, used channels and a press on Escape change nothing, Undo brings it back, and Remove takes it out of the show", async ({ page, engine: ENGINE, own, network, show }) => {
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
  const pressSpot = pressSpotOf(page);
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
  await expect(ghostOf(page)).toContainText("Channels: used by Strobe");
  await expect(lineOf(page)).toContainText("Channels: used by Strobe");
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
  await expect(lineOf(page)).toContainText("Put a fixture on the DMX map");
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
  await expect(lineOf(page)).toContainText("Channels: used by Strobe");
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

  // 9. A press selects the Haze, at 1/25 with 2 channels. A press with Shift on the UV wash selects all from there by their addresses: the Haze, the Ball, the Strobe and the UV wash.
  // A press with Command takes the Ball out of them, and another one brings it back. Then he takes it out again.
  const selectedOf = () => widgetOf(page, "DMX map").getByRole("option", { selected: true });
  const pressWith = async (key: string, address: number) => {
    await page.keyboard.down(key);
    await pressSpot(address);
    await page.keyboard.up(key);
  };
  await pressSpot(25);
  await pressWith("Shift", 300);
  for (const block of [blockOf(page, "Haze", 25, 2), blockOf(page, "Ball", 31, 49), blockOf(page, "Strobe", 81, 7), blockAt(page, 300)]) await expect(block).toHaveAttribute("aria-selected", "true");
  await expect(selectedOf()).toHaveCount(4);
  await expect(lineOf(page)).toContainText("4 fixtures");
  for (const [count, ball] of [[3, "false"], [4, "true"], [3, "false"]] as const) {
    await pressWith("Meta", 31);
    await expect(blockOf(page, "Ball", 31, 49)).toHaveAttribute("aria-selected", ball);
    await expect(selectedOf()).toHaveCount(count);
    await expect(lineOf(page)).toContainText(count === 4 ? "4 fixtures" : /Haze|Strobe/);
  }

  // A drag of the UV wash from 1/300 to 1/400 moves the 3 selected ones by 100 channels: the Haze to 1/125 and the Strobe to 1/181. The Ball stays. Command Z takes the full drag back.
  const expectThree = async (by: number, why: string) => {
    await expect(blockOf(page, "Haze", 25 + by, 2), why).toHaveCount(1);
    await expect(blockOf(page, "Strobe", 81 + by, 7), why).toHaveCount(1);
    await expect(blockOf(page, "Ball", 31, 49), why).toHaveCount(1);
    await expectAt(300 + by, why);
  };
  expect(await commandsFor(() => dragSpots(300, 400, async () => {
    await expect(ghostOf(page)).toHaveCount(1);
    await expectCovers(page, ghostOf(page), 400, "the ghost of the UV wash");
    await expectCovers(page, ghostOf(page, "Haze"), 125, "the ghost of the Haze", 2);
    await expectCovers(page, ghostOf(page, "Strobe"), 181, "the ghost of the Strobe", 7);
  }))).toEqual(["Move"]);
  await expectThree(100, "after the drag of 3 fixtures");
  expect(await commandsFor(() => page.keyboard.press("Meta+z"))).toEqual(["Undo"]);
  await expectThree(0, "after Command Z");

  // Command Backspace is Release and not Remove: the light of the UV wash goes, and the 3 selected fixtures stay.
  expect(await commandsFor(() => page.keyboard.press("Meta+Backspace"))).toEqual(["Release"]);
  await expectOutput(outputWith(), "after Command Backspace");
  await expect(selectedOf()).toHaveCount(3);
  await uvWashToFull();
  await expectThree(0, "at full after Command Backspace");
  await pressSpot(250);

  // 10. The windows: the block is in view, and nothing is cut.
  await dragSpots(300, 100);
  for (const size of WINDOWS) {
    await page.setViewportSize(size);
    await expectWhole(page, WIDGETS);
    await expect(blockAt(page, 100)).toBeInViewport({ ratio: 1 });
    await expectAt(100, `the window with a width of ${size.width}`);
    await page.screenshot({ path: `harness/out/b4/desk/patch-${size.width}.png` });
  }

  // 11. The engine stops while Move waits for a press: Move ends and is off, and so is Blackout. After the new start, with the same page, Move does not wait, a press on the map moves nothing, and a new Move works down to the output.
  const move = actionOf(page, "Move");
  const blackout = widgetOf(page, "Blackout").getByRole("button", { name: "Blackout", exact: true });
  await blockAt(page, 100).click();
  await page.keyboard.press("m");
  await expect(move).toHaveAttribute("aria-pressed", "true");
  await afterFile(show, () => readFileSync(show, "utf8"), "the last move is in the show file").toMatch(/"name":"UV wash",.*"address":100\}/);
  await own.end();
  await expect(page.getByRole("alert").filter({ hasText: "Engine: not connected" })).toBeVisible();
  await expect(widgetOf(page, "State of the rig")).toContainText("Not connected");
  await expect(move).toHaveAttribute("aria-pressed", "false");
  for (const control of [move, blackout]) await expect(control).toHaveAttribute("aria-disabled", "true");
  await own.startAgain();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(move).toHaveAttribute("aria-pressed", "false");
  await uvWashToFull();
  await expectAt(100, "after the new start of the engine");
  await pressSpot(250);
  await expectAt(100, "a press on the map after the new start");
  await blockAt(page, 100).click();
  await page.keyboard.press("m");
  await pressSpot(250);
  await expectAt(250, "a new Move after the new start");
});

// The fixture library, at the left of the DMX map in the layout Patch: `library` in the text of the screen, at [0, 0, 4, 16] of 24 x 16, least 2 x 3 cells of 12 x 8. What the window must have:
// - region "Fixture library" with the search box "Search the library", which searches with each letter. Below it is the list box "Fixture types": an option for each type whose maker, name or kind has each word,
//   with the maker and the name as its name, "Proel Analogue Dimmer 6Ch". The selected type has `aria-selected`;
// - the radio group "Mode" in Fixture details, while a type is selected: a radio button for each mode with its channels, "6Ch Mode (6)" and "1Ch Group Mode (1)". The mode that the engine proposes is on at first: here the first one.
//   The choice stays until he selects another type;
// - before Move, the region "Actions" has the text field "Quantity" and the buttons "Add" (key Enter, from Quantity) and "Place" (key P, `aria-pressed` while it waits for a press on the map).
//   With no selected type both are off: "Add: Select a type in the library". After Add the quantity is 1 again;
// - a drag of a type and Place show the ghost: the note "Analogue Dimmer 6Ch". It stands at the first free place from the pointer on (`Places`), and the drop goes there;
// - a double press on a type and Enter put it at the free channel that he pressed last on the map, else at the first free place of the show. The first Enter in the search takes the first result and goes to Quantity.
//   Enter in Quantity adds, and the keys stay in Quantity. A quick second Enter waits for the first one: 3 times Enter are 3 fixtures at 3 places;
// - the new fixtures are selected. 1 gesture is 1 step of Undo;
// - with no place for the type, the line of actions says NO_PLACE, and the page sends no command. Place waits on.
test.describe(() => {
  // An empty show, and all fixture files: no search in the few files of the other tests has a long list of results.
  test.use({ show: async ({}, use, testInfo) => use(testInfo.outputPath("new.bossylights")), library: async ({}, use) => use("fixtures/qlcplus") });

  const NO_PLACE = /Free place( from \d+\/\d+)?: none/;
  /** A maker with many types: the files in fixtures/qlcplus/Stairville. No other type has this word. The search of the engine gives at most 50 types, and the list shows all of them. */
  const MANY = { maker: "stairville", types: 103 };

  test("a new fixture from the library in 5 ways, each at its address: a drag, Place and a press, a double press, Enter, and a free place first. Used channels give the next free place, 3 times Enter adds 3, 1 Undo takes back 4, and a full rig says so", async ({ page, engine: ENGINE, network }) => {
    const device = await network.plug("Strip");
    expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: device.address, color: "Rgbw" } }, universes: [1], rate: null } })).toBe("Accepted");
    const expectOutput = (lit: Lit, why: string) => afterEngine(() => litAt(ENGINE, OUTPUT, [1]), why).toEqual({ first: 1, full: true, lit });
    const { search, types, typeOf, quantity, modeOf } = libraryOf(page);
    const type = typeOf("Proel", DIMMER);
    const press = (widget: string, name: string) => widgetOf(page, widget).getByRole("button", { name, exact: true }).click();
    const pressSpot = pressSpotOf(page);
    const dragTo = async (address: number, held?: () => Promise<void>) => drag(page, await middleOf(type), await spotOf(page, 1, address), held);
    /** The ghost of the type covers only the channel `address`, and it is not red. It is there after the engine gave the free place. */
    const expectGhost = async (address: number) => {
      await expect(ghostOf(page, DIMMER)).toHaveCount(1);
      await settled(page);
      await expectCovers(page, ghostOf(page, DIMMER), address, `the ghost at 1/${address}`, 1);
      await afterTransitions(page, () => edgeOf(ghostOf(page, DIMMER)), `the ghost at 1/${address}`).not.toContain(RED);
    };
    const patch = async () => (await query(ENGINE)).patch;
    /** The show has exactly 1 fixture at each of `addresses` of universe 1, and the map shows each one. */
    const expectPatched = async (addresses: number[], why: string) => {
      await expect(widgetOf(page, "DMX map").getByRole("option"), why).toHaveCount(addresses.length);
      await afterEngine(async () => (await patch()).map(({ universe, address }) => `${universe}/${address}`).sort(), why).toEqual(addresses.map((address) => `1/${address}`).sort());
    };
    /** Sets the fixtures at `addresses` to full: exactly their bytes are 255. Then Release takes the light away again. */
    const expectLightAt = async (addresses: number[], why: string) => {
      await expectOutput({}, `${why}: before`);
      const fixtures = (await patch()).filter(({ address }) => addresses.includes(address));
      for (const { fixture } of fixtures) expect(await send(ENGINE, { SetIntensity: { target: { Fixture: { fixture } }, intensity: FULL } })).toHaveProperty("Grabbed");
      await expectOutput(Object.fromEntries(addresses.map((address) => [`1/${address}`, 255])), why);
    };
    const releaseAll = async () => {
      await press("Release", "Release");
      await expectOutput({}, "after Release");
    };

    await openDesk(page, ENGINE);
    await recordCommands(page);
    await expectPatched([], "at the start");
    for (const name of ["Add", "Place"]) {
      await expect(actionOf(page, name)).toHaveAttribute("aria-disabled", "true");
      const { x, y } = await middleOf(actionOf(page, name));
      await page.mouse.click(x, y);
      await expect(lineOf(page)).toContainText(`${name}: Select a fixture type`);
    }

    // 1. The search. The list shows all types of a maker. Another text shows its own results.
    await search.click();
    await page.keyboard.type(MANY.maker);
    await expect(types).toHaveCount(MANY.types);
    for (const size of WINDOWS) {
      await page.setViewportSize(size);
      await expectWhole(page, WIDGETS);
      await page.screenshot({ path: `harness/out/b4/desk/library-${size.width}.png` });
    }
    await page.setViewportSize(WINDOWS[0]!);
    await search.fill("proel analogue");
    await expect(types).toHaveCount(1);
    await type.click();
    await expect(type).toHaveAttribute("aria-selected", "true");
    await expect(lineOf(page)).toContainText(DIMMER);
    for (const name of ["Add", "Place"]) await expect(actionOf(page, name)).not.toHaveAttribute("aria-disabled", "true");
    await expect(modeOf("6Ch Mode (6)")).toBeChecked();
    await modeOf("1Ch Group Mode (1)").click();
    await expect(modeOf("1Ch Group Mode (1)")).toBeChecked();
    await expectPatched([], "a press on a type and on a mode adds nothing");

    // 2. The 5 ways. With no place from the hand, the first free channel of the show is 1/1, and then 1/2.
    const ways: Array<{ way: string; address: number; put: () => Promise<void> }> = [
      { way: "a drag", address: 100, put: () => dragTo(100, () => expectGhost(100)) },
      {
        way: "P and a press",
        address: 200,
        put: async () => {
          await type.click();
          await page.keyboard.press("p");
          await expect(actionOf(page, "Place")).toHaveAttribute("aria-pressed", "true");
          await pressSpot(200);
          await expect(actionOf(page, "Place")).not.toHaveAttribute("aria-pressed", "true");
        },
      },
      { way: "a double press", address: 1, put: () => type.dblclick() },
      {
        way: "Enter in the search and in Quantity",
        address: 2,
        put: async () => {
          await search.click();
          await page.keyboard.press("Enter");
          await expectFrame(quantity, "after Enter in the search");
          await page.keyboard.press("Enter");
        },
      },
      {
        way: "a free place first and then Enter",
        address: 300,
        put: async () => {
          await pressSpot(300);
          await search.click();
          await page.keyboard.press("Enter");
          await expectFrame(quantity, "after Enter in the search");
          await page.keyboard.press("Enter");
        },
      },
    ];
    const addresses: number[] = [];
    /** The name of the fixture that he adds as number `nth`. */
    const nameOfNew = (nth: number) => (nth === 1 ? DIMMER : `${DIMMER} ${nth}`);
    for (const { way, address, put } of ways) {
      await put();
      const block = blockOf(page, nameOfNew(addresses.length + 1), address, 1);
      await expect(block, way).toHaveAttribute("aria-selected", "true");
      await expectCovers(page, block, address, way, 1);
      await expect(ghostOf(page, DIMMER), way).toHaveCount(0);
      addresses.push(address);
      await expectPatched(addresses, way);
      await expectLightAt([address], way);
      await releaseAll();
    }
    const made = await patch();
    expect(made.map(({ name, number }) => [name, number]), "each new one has the next name and the next number").toEqual(ways.map((_, at) => [nameOfNew(at + 1), at + 1]));
    // `first` is the number of its first light, and `runs` has its channels: both come from the number and the address.
    const records = made.map(({ fixture: _, name: _name, number: _number, address: _at, first: _first, runs: _runs, ...record }) => record);
    expect(records[0]).toMatchObject({ maker: "Proel", model: DIMMER, mode: "1Ch Group Mode", universe: 1, channels: 1 });
    for (const record of records) expect(record, "each way gives the same record").toEqual(records[0]);

    // 3. 1/1 and 1/2 are used: the ghost stands at 1/3, and the drop goes there.
    await dragTo(1, () => expectGhost(3));
    await expect(blockOf(page, nameOfNew(6), 3, 1)).toHaveAttribute("aria-selected", "true");
    await expectPatched([...addresses, 3], "a drop on used channels");
    await expectLightAt([3], "a drop on used channels");
    await releaseAll();

    // 4. 3 times Enter in Quantity adds 3 fixtures. The last 2 come at once: the second of them comes before the engine gave the place of the first one.
    await search.click();
    await page.keyboard.press("Enter");
    await expectFrame(quantity, "after Enter in the search");
    await page.keyboard.press("Enter");
    await expect(blockOf(page, nameOfNew(7), 4, 1)).toHaveAttribute("aria-selected", "true");
    await expectFrame(quantity, "after Enter in Quantity");
    await quantity.evaluate((field) => {
      for (let enter = 0; enter < 2; enter++) for (const type of ["keydown", "keyup"]) field.dispatchEvent(new KeyboardEvent(type, { key: "Enter", code: "Enter", bubbles: true, cancelable: true }));
    });
    const seven = [...addresses, 3, 4, 5, 6];
    await expect(blockOf(page, nameOfNew(9), 6, 1)).toHaveCount(1);
    await expectPatched(seven, "3 times Enter in Quantity");
    await expectFrame(quantity, "after 3 times Enter");
    await expectLightAt([4, 5, 6], "3 times Enter in Quantity");
    await releaseAll();

    // 5. Quantity 4 and Add: 4 fixtures in a row, all selected. The Undo of Add takes all 4 back. The values of the Programmer are steps of their own.
    await quantity.fill("4");
    await actionOf(page, "Add").click();
    await expect(lineOf(page)).toContainText(/\d+ to \d+/);
    await expectPatched([...seven, 7, 8, 9, 10], "Quantity 4");
    await expect(quantity).toHaveValue("1");
    await expectLightAt([7, 8, 9, 10], "Quantity 4");
    await undoOfPatch(page, ENGINE);
    await expectPatched(seven, "1 Undo of Quantity 4");
    await expectOutput({}, "1 Undo of Quantity 4");

    // 6. Another client fills each channel of the 8 universes of this desk: 128 pixels with 4 channels are 512. No way finds a place, and the show stays as it is.
    expect(await send(ENGINE, { Unpatch: { fixtures: (await patch()).map(({ fixture }) => fixture) } })).toBe("Accepted");
    for (let universe = 1; universe <= 8; universe++) expect(await send(ENGINE, { PatchStrip: { name: `Strip ${universe}`, pixels: 128, color: "Rgbw", at: { universe, address: 1 } } })).toHaveProperty("Patched");
    const blocks = widgetOf(page, "DMX map").getByRole("option");
    await expect(blocks).toHaveCount(8);
    const nowhere: Array<{ way: string; put: () => Promise<void> }> = [
      { way: "a drag", put: () => dragTo(100) },
      { way: "a double press", put: () => type.dblclick() },
      {
        way: "Enter",
        put: async () => {
          await search.click();
          await page.keyboard.press("Enter");
          await page.keyboard.press("Enter");
        },
      },
      {
        way: "Place",
        put: async () => {
          await type.click();
          await page.keyboard.press("p");
          await pressSpot(100);
        },
      },
    ];
    for (const { way, put } of nowhere) {
      await expect(lineOf(page), `before ${way}`).not.toContainText(NO_PLACE);
      expect(await sentBy(page, async () => {
        await put();
        await expect(lineOf(page), way).toContainText(NO_PLACE);
        await settled(page);
      }), way).toEqual([]);
      await expect(blocks, way).toHaveCount(8);
      await expect(actionOf(page, "Place"), way).toHaveAttribute("aria-pressed", String(way === "Place"));
      // The words go with the next press.
      await page.keyboard.press("Escape");
    }
    await expect(actionOf(page, "Place")).toHaveAttribute("aria-pressed", "false");
  });

  /** Sets the output for `universes`, and gives the check of its channels: `lit`, and no other channel that is not 0. */
  const plugIn = async (engine: string, address: string, universes: number[]) => {
    expect(await send(engine, { SetOutput: { output: OUTPUT, kind: { Ddp: { address, color: "Rgbw" } }, universes, rate: null } })).toBe("Accepted");
    return (lit: Lit, why: string) => afterEngine(() => litAt(engine, OUTPUT, universes), why).toEqual({ first: 1, full: true, lit });
  };
  /** The channels `first` to `last` of a universe at 255. */
  const fullFrom = (universe: number, first: number, last: number): Lit => Object.fromEntries(Array.from({ length: last - first + 1 }, (_, at) => [`${universe}/${first + at}`, 255]));

  // The whole of Patch for a rig of an operator. More that the window must have:
  // - the list box "Fixture types" starts with all makers: a button "Proel 7" with `aria-expanded` for each one, in the order of a person (beamZ is after Ayrton). A press shows its types. With a text, all makers with a result are open.
  //   The option "Pixel panel" is the first one, and it is not in a kind. The group "Letters" has a button for each first letter, which brings its first maker into view. The types that he added are also under "Recently used" while the search is empty;
  // - the radio group "Kind": All, Moving head, Wash, Bar, Strobe, Effect, Laser, Haze, Dimmer and Other, from the kinds of `Types`: Color Changer is Wash, Scanner is Moving head, both kinds of LED Bar are Bar, Smoke and Hazer are Haze, Flower and Fan are Effect. A word as "6ch" finds the types with a mode of 6 channels.
  //   With no result in a kind the list says `No results for "rush mh6" in Dimmer`, and the button "1 result in All" selects All;
  // - Fixture details of a type, before Add: its name as a heading, "Martin · Moving head", "Click Add to patch at 1/1", the field "Address" ("First address" with a quantity above 1), which selects the place, the modes and the channels of the mode,
  //   and the list "Group for the new fixtures": New group by name, No group, and each group. A new fixture is then in this group, in the same step of Undo. "+ New group" with nothing selected makes an empty group;
  // - the actions Change type (Y), Copy (C), Close gaps (G) and Rename (W) between Place, Move and Remove. While a type is selected, only Add, Place and Change type work, and Change type shows the fixtures that it changes;
  // - Copy waits for a press on the map or for a typed address, as Move. The quantity counts for it, and is 1 again after it. The copies have the type, the mode and the options of their fixture, are in its groups, and are selected;
  // - Close gaps works inside each universe, and the line says "New address: 2 fixtures" or "Gaps: none". When the selected fixtures are in 2 universes, Fixture details has the button "Also close the gaps between universes".
  //   No question before it, and none for the field "First address": Undo takes them back;
  // - the button "Universe 1" beside each universe of the map selects its fixtures. While a type is selected, new fixtures start at its first free place. The arrows go through the fixtures and not to this button. The radio group "Size" has S, M and L: 512, 64 and 32 channels in a line.
  //   The heading of the map shows the address under the mouse;
  // - Command A in the list selects each row that shows. Remove of all fixtures asks 1 time: the button says Confirm.
  test("an operator patches a rig from an empty show: 4 moving heads, a dimmer pack and a bar from the library, with groups, names, modes and addresses. Then he changes types, copies, closes gaps and removes, and the light follows each time", async ({ page, engine: ENGINE, network }) => {
    const device = await network.plug("Strip");
    const expectOutput = await plugIn(ENGINE, device.address, [1, 2]);
    const fullAt = async (fixture: number) => expect(await send(ENGINE, { SetIntensity: { target: { Fixture: { fixture } }, intensity: FULL } })).toHaveProperty("Grabbed");
    /** The show has exactly these fixtures. */
    const expectRig = (rig: Record<string, string>, why: string) =>
      afterEngine(async () => Object.fromEntries((await query(ENGINE)).patch.map(({ name, universe, address, channels }) => [name, `${universe}/${address}, ${channels}`])), why).toEqual(rig);
    const expectGroups = (groups: Record<string, number[]>, why: string) =>
      afterEngine(async () => Object.fromEntries((await query(ENGINE)).groups.map(({ name, members }) => [name, members.map((member) => ("Fixture" in member ? member.Fixture.fixture : member))])), why).toEqual(groups);
    const { library, search, types, typeOf, quantity, modeOf } = libraryOf(page);
    const { map, rows, rowOf, filter, show, press, expectNames } = listOf(page);
    const details = detailsOf(page);
    const groupName = details.getByRole("textbox", { name: "Name of the group", exact: true });
    const newAddress = lineOf(page).getByRole("textbox", { name: "New address", exact: true });
    const key = (name: string) => page.keyboard.press(name);
    const pressUndo = () => widgetOf(page, "Undo and Redo").getByRole("button", { name: "Undo", exact: true }).click();
    const commandsFor = async (act: () => Promise<void>) =>
      (await sentBy(page, async () => {
        await act();
        await settled(page);
      })).map(nameOf);
    /** He writes the name of the selected fixtures in Fixture details. */
    const rename = async (field: "Name" | "Names", name: string) => {
      await fieldOf(page, field).fill(name);
      await key("Enter");
    };

    await openDesk(page, ENGINE);
    await recordCommands(page);
    for (const text of ["0 fixtures", "0 channels", "0 universes in use", "No groups yet"]) await expect(details).toContainText(text);
    for (const [name, why] of [["Change type", "Select a fixture type"], ["Copy", "Select a fixture"], ["Close gaps", "Select a fixture"], ["Rename", "Select a fixture"]] as const) {
      await expect(actionOf(page, name)).toHaveAttribute("aria-disabled", "true");
      const { x, y } = await middleOf(actionOf(page, name));
      await page.mouse.click(x, y);
      await expect(lineOf(page)).toContainText(`${name}: ${why}`);
    }

    // 1. The library with no text: the makers, counted by hand in fixtures/qlcplus.
    const makers = library.getByRole("button", { expanded: false });
    await expect(makers).toHaveCount(147);
    await expect(makers).toContainText(["Abstract", "Acme", "ADB", "AFX", "Ayra", "Ayrton", "beamZ", "Betopper", "Cameo", "Proel"]);
    await expect(types).toHaveCount(1);
    const proel = library.getByRole("button", { name: "Proel 7", exact: true });
    await library.getByRole("group", { name: "Letters", exact: true }).getByRole("button", { name: "P", exact: true }).click();
    await expect(library.getByRole("button", { name: "Philips 1", exact: true })).toBeInViewport({ ratio: 0.9 });
    await proel.click();
    await expect(library.getByRole("button", { name: "Proel 7", expanded: true, exact: true })).toBeVisible();
    await expect(types).toHaveCount(8);
    // Each kind has the types with these words as <Type> in the files, counted in fixtures/qlcplus. The number at a maker is the number of its types, so their sum is the number of the kind.
    const kinds: Array<[kind: string, types: number, words: string]> = [
      ["Moving head", 695, "583 Moving Head and 112 Scanner"],
      ["Wash", 613, "Color Changer"],
      ["Bar", 140, "73 LED Bar (Beams) and 67 LED Bar (Pixels)"],
      ["Strobe", 55, "Strobe"],
      ["Effect", 121, "32 Effect, 88 Flower and 1 Fan"],
      ["Laser", 54, "Laser"],
      ["Haze", 58, "42 Smoke and 16 Hazer"],
      ["Dimmer", 26, "Dimmer"],
      ["Other", 20, "Other"],
      ["All", 1782, "all files"],
    ];
    for (const [kind, count, words] of kinds) {
      await choiceOf(library, "Kind", kind).click();
      await expect.poll(async () => (await library.getByRole("button", { name: / \d+$/ }).allTextContents()).reduce((sum, maker) => sum + Number(/\d+$/.exec(maker.trim())?.[0]), 0), `${kind}: ${words}`).toBe(count);
    }
    // Of the 7 types of Proel, 1 is a dimmer. Of all dimmers, 2 have a mode with 6 channels.
    await choiceOf(library, "Kind", "Dimmer").click();
    await expect(library.getByRole("button", { name: "Proel 1", expanded: true, exact: true })).toBeVisible();
    await expect(types).toHaveCount(1);
    await search.fill("6ch");
    await expect(types).toHaveCount(2);
    for (const type of [typeOf("Botex", "DPX 620 III"), typeOf("Proel", DIMMER)]) await expect(type).toBeVisible();
    await search.fill("rush mh6");
    await expect(library).toContainText("No results: rush mh6");
    await library.getByRole("button", { name: "1 result in All", exact: true }).click();
    await expect(choiceOf(library, "Kind", "All")).toBeChecked();
    await expect(typeOf("Martin", "Rush MH6 Wash")).toBeVisible();

    // 2. 4 moving heads with 14 channels: Enter, the quantity, Enter. The Strobe is their first channel, and it rests at 8, the lowest value of its first range "Open". The Dimmer is the second channel, and Dimmer fine the third one.
    // Pan and tilt, the channels 10 and 12, rest in the middle.
    const strobes = (...addresses: number[]): Lit => Object.fromEntries(addresses.flatMap((address) => [[`1/${address}`, 8], [`1/${address + 9}`, 128], [`1/${address + 11}`, 128]]));
    await search.click();
    await key("Enter");
    await expect(details.getByRole("heading", { name: "Rush MH6 Wash", exact: true })).toBeVisible();
    for (const text of ["Martin · Moving head", "Add at: 1/1", "2 Dimmer"]) await expect(details).toContainText(text);
    await expect(fieldOf(page, "Address")).toHaveValue("1/1");
    await page.keyboard.type("4");
    await expect(fieldOf(page, "First address")).toHaveValue("1/1");
    await key("Enter");
    await expect(details).toContainText("4 selected");
    await expect(quantity).toHaveValue("1");
    await expectOutput(strobes(1, 15, 29, 43), "4 new moving heads");
    await expectGroups({ "Rush MH6 Wash": [1, 2, 3, 4] }, "4 new fixtures of 1 type are a group with their name");
    await rename("Names", "Mover");
    await expectGroups({ Mover: [1, 2, 3, 4] }, "the group gets the new name of its fixtures");
    await expectRig({ "Mover 1": "1/1, 14", "Mover 2": "1/15, 14", "Mover 3": "1/29, 14", "Mover 4": "1/43, 14" }, "the names of 4 fixtures");
    await fullAt(1);
    // The Mover has no colour yet: the desk makes it white, at its White channel 7.
    const mover = { "1/2": 255, "1/3": 255, "1/7": 255 };
    await expectOutput({ ...strobes(1, 15, 29, 43), ...mover }, "Mover 1 at full");
    // The first Escape ends the field, and the second one ends the selection.
    for (const _ of ["the field", "the selection"]) await key("Escape");
    await details.getByRole("button", { name: "Mover", exact: true }).click();
    await groupName.fill("Movers");
    await key("Enter");
    await expectGroups({ Movers: [1, 2, 3, 4] }, "the operator gives the group another name");

    // An empty group, for fixtures that come later.
    await details.getByRole("button", { name: "+ New group", exact: true }).click();
    await expect(groupName).toBeFocused();
    await page.keyboard.type("Front");
    await key("Enter");
    await expectGroups({ Movers: [1, 2, 3, 4], Front: [] }, "a group with no fixture");
    await expect(details.getByRole("button", { name: "Select 4", exact: true })).toBeVisible();
    await expect(details.getByRole("button", { name: "no fixtures", exact: true })).toHaveAttribute("aria-disabled", "true");

    // 3. A dimmer pack at an address that he types before Add, in the empty group. 1 Undo takes it out of the show and of the group.
    await search.fill("");
    await expect(library).toContainText("Recently used");
    await search.fill("proel analogue");
    await typeOf("Proel", DIMMER).click();
    // The movers use 1/1: the field says it, with the address that Add takes.
    await fieldOf(page, "Address").fill("1/1");
    await key("Enter");
    await expect(details).toContainText("1/1 is used, next free 1/57");
    await expect(actionOf(page, "Add at 1/57")).toContainText("1/1 is used");
    await expect(fieldOf(page, "Address")).toHaveAttribute("aria-invalid", "true");
    await fieldOf(page, "Address").fill("1/101");
    await key("Enter");
    await expect(details).toContainText("Add at: 1/101");
    await details.getByRole("combobox", { name: /^Group for the new fixtures/ }).click();
    await page.getByRole("option", { name: /^Front/ }).click();
    await actionOf(page, "Add at 1/101").click();
    await expect(blockOf(page, DIMMER, 101, 6)).toHaveAttribute("aria-selected", "true");
    await expect(lineOf(page), "the line says where it is").toContainText(/Added: .+ · At: 1\/101/);
    await expectGroups({ Movers: [1, 2, 3, 4], Front: [5] }, "the dimmer pack in its group");
    await pressUndo();
    await expect(blockOf(page, DIMMER, 101, 6)).toHaveCount(0);
    await expectGroups({ Movers: [1, 2, 3, 4], Front: [] }, "1 Undo of Add");
    await typeOf("Proel", DIMMER).click();
    await fieldOf(page, "Address").fill("1/101");
    await key("Enter");
    await details.getByRole("combobox", { name: /^Group for the new fixtures/ }).click();
    await page.getByRole("option", { name: /^Front/ }).click();
    await actionOf(page, "Add at 1/101").click();
    await rename("Name", "Dimmers 1");
    await fullAt(5);
    await expectOutput({ ...strobes(1, 15, 29, 43), ...mover, ...fullFrom(1, 101, 106) }, "the dimmer pack at full");

    // 4. The bar. Its file has the modes with 3, 6, 8, 12 and 16 channels. The desk proposes the mode that can do the most for the light, with the most channels: 16. He takes the mode with 6 channels: red, green, blue and the dimmer.
    await search.fill("dotz bar 1.4");
    const bar = typeOf("American DJ", "Dotz Bar 1.4");
    await bar.click();
    for (const mode of [3, 6, 8, 12, 16]) await expect(modeOf(`${mode} Channel (${mode})`), "the mode for a new fixture").toBeChecked({ checked: mode === 16 });
    await modeOf("6 Channel (6)").click();
    await drag(page, await middleOf(bar), await spotOf(page, 1, 121));
    await expect(blockOf(page, "Dotz Bar 1.4", 121, 6)).toHaveAttribute("aria-selected", "true");
    await rename("Name", "Front bar");
    await fullAt(6);
    expect(await send(ENGINE, { SetColour: { target: { Fixture: { fixture: 6 } }, red: FULL, green: 0, blue: 0 } })).toHaveProperty("Grabbed");
    const others: Lit = { ...strobes(1, 15, 29, 43), ...mover, ...fullFrom(1, 101, 106) };
    await expectOutput({ ...others, "1/121": 255, "1/124": 255 }, "the bar in red");

    // 5. Another mode, in the list. With 8 channels the Color macros are the fourth one and rest at 7, the middle of "No function" from 0 to 15. The dimmer is the sixth one.
    await show("List");
    await rowOf("Front bar").getByRole("combobox", { name: /^Mode of Front bar/ }).click();
    await page.getByRole("option", { name: "8 Channel", exact: true }).click();
    await expect(rowOf("Front bar").getByRole("cell")).toHaveText(["6", "Front bar", "1/121", "Dotz Bar 1.4", /8 Channel$/, "8", "", `DDP to ${device.address}`]);
    await expectOutput({ ...others, "1/121": 255, "1/124": 7, "1/126": 255 }, "the bar keeps its red and its intensity in the new mode");

    // 6. Another type. The fixture stays selected while he selects a type, and the line works only on the type. Of its modes with the same channels, the desk proposes the usual one: dimmer, red, green, blue and white. He takes RGBW Dimmer, which has the dimmer as its fifth channel.
    await press("Front bar");
    await search.fill("generic rgbw");
    await typeOf("Generic", "Generic RGBW").click();
    await expect(modeOf("Dimmer RGBW (5)")).toBeChecked();
    await modeOf("RGBW Dimmer (5)").click();
    await expect(actionOf(page, "Change type")).toContainText("Front bar");
    const remove = await middleOf(actionOf(page, "Remove"));
    expect(await commandsFor(() => page.mouse.click(remove.x, remove.y)), "Remove while a type is selected").toEqual([]);
    await expect(lineOf(page)).toContainText("Remove: Select in DMX map");
    await actionOf(page, "Change type").click();
    await expect(rowOf("Front bar").getByRole("cell").nth(COLUMNS.indexOf("Type"))).toHaveText("Generic RGBW");
    const barOn = { "1/121": 255, "1/125": 255 };
    await expectOutput({ ...others, ...barOn }, "the bar keeps its red and its intensity with another type");

    // 7. A copy of 2 fixtures at once. The dimmer pack has a Maximum intensity of 50% (255 × 50 / 100 = 127.5, so 128) and is excluded from Blackout, and its copy has the same. The copy of the bar is excluded from nothing. It starts at the first free channel after the first copy, and its dimmer is its fifth channel.
    for (const option of [{ MaximumIntensity: 50 }, { ExcludeBlackout: true }]) expect(await send(ENGINE, { SetOption: { fixtures: [5], option } })).toBe("Accepted");
    await press("Dimmers 1");
    await press("Front bar", ["Meta"]);
    await actionOf(page, "Copy").click();
    await page.keyboard.type("2/101");
    await key("Enter");
    await expect(rows).toHaveCount(8);
    await afterEngine(async () => (await query(ENGINE)).patch.slice(6).map(({ fixture, universe, address, channels }) => `${fixture}: ${universe}/${address}, ${channels}`), "the copies of 2 fixtures").toEqual(["7: 2/101, 6", "8: 2/121, 5"]);
    for (const fixture of [7, 8]) await fullAt(fixture);
    const halves = Object.fromEntries([...Object.keys(fullFrom(1, 101, 106)), ...Object.keys(fullFrom(2, 101, 106))].map((channel) => [channel, 128]));
    await expectOutput({ ...others, ...halves, ...barOn, "2/124": 255, "2/125": 255 }, "the copies of 2 fixtures at full: the copy of the bar has no colour, so it is white");
    const blackout = widgetOf(page, "Blackout").getByRole("button", { name: "Blackout", exact: true });
    await blackout.click();
    // Blackout also closes the shutter of a moving head: 0 is the first value of its range "Closed".
    const positions = Object.fromEntries(Object.entries(strobes(1, 15, 29, 43)).filter(([, value]) => value === 128));
    await expectOutput({ ...halves, ...positions, "1/7": 255, "1/121": 255, "2/124": 255 }, "the copies of 2 fixtures in Blackout: the heads keep their position, and the colour channels keep their values");
    await blackout.click();
    for (const _ of ["the copies", "the first option", "the second option"]) await undoOfPatch(page, ENGINE);
    await expectOutput({ ...others, ...barOn }, "1 Undo of the copies, and 2 of the options");

    // 2 copies of the dimmer pack in universe 2. They are in its group, and 1 Undo takes both away.
    const movers = { "Mover 1": "1/1, 14", "Mover 2": "1/15, 14", "Mover 3": "1/29, 14", "Mover 4": "1/43, 14" };
    const copies = { "Dimmers 1": "1/101, 6", "Dimmers 2": "2/1, 6", "Dimmers 3": "2/7, 6" };
    const copy = async () => {
      await press("Dimmers 1");
      await quantity.fill("2");
      await actionOf(page, "Copy").click();
      await expect(actionOf(page, "Copy")).toHaveAttribute("aria-pressed", "true");
      await page.keyboard.type("2/1");
      await expect(newAddress).toHaveValue("2/1");
      await key("Enter");
      await expect(rows).toHaveCount(8);
      await expect(quantity).toHaveValue("1");
    };
    await copy();
    await pressUndo();
    await expectRig({ ...movers, "Dimmers 1": "1/101, 6", "Front bar": "1/121, 5" }, "1 Undo of 2 copies");
    await expectGroups({ Movers: [1, 2, 3, 4], Front: [5] }, "1 Undo of 2 copies");
    await copy();
    for (const name of ["Dimmers 2", "Dimmers 3"]) await expect(rowOf(name)).toHaveAttribute("aria-selected", "true");
    await expectRig({ ...movers, ...copies, "Front bar": "1/121, 5" }, "2 copies");
    await expectGroups({ Movers: [1, 2, 3, 4], Front: [5, 7, 8] }, "the copies are in the group");
    await fullAt(7);
    await expectOutput({ ...others, ...barOn, ...fullFrom(2, 1, 6) }, "the first copy at full");

    // 8. Mover 2 goes, and Close gaps moves the 2 after it. Command A selects only the rows of the filter.
    await press("Mover 2");
    await key("Backspace");
    await expect(rowOf("Mover 2")).toHaveCount(0);
    await filter.fill("mover");
    await expectNames(["Mover 1", "Mover 3", "Mover 4"], "the filter");
    await press("Mover 3");
    const { x, y } = await middleOf(actionOf(page, "Close gaps"));
    await page.mouse.click(x, y);
    await expect(lineOf(page)).toContainText("Close gaps: Select 2 or more fixtures");
    await key("Meta+a");
    await expect(details).toContainText("3 selected");
    await actionOf(page, "Close gaps").click();
    await expect(lineOf(page)).toContainText("New address: 2 fixtures");
    const three = { "Mover 1": "1/1, 14", "Mover 3": "1/15, 14", "Mover 4": "1/29, 14" };
    await expectRig({ ...three, ...copies, "Front bar": "1/121, 5" }, "Close gaps");
    const inLine: Lit = { ...strobes(1, 15, 29), ...mover, ...barOn };
    await expectOutput({ ...inLine, ...fullFrom(1, 101, 106), ...fullFrom(2, 1, 6) }, "Close gaps");
    await key("g");
    await expect(lineOf(page)).toContainText("Gaps: none");

    // 9. The dimmer packs are in 2 universes, and each universe has no gap. Over the universes they go in 1 line, with 1 press. Then a typed address for all 3. Each one is 1 step of Undo.
    await filter.fill("dimmers");
    await press("Dimmers 1");
    await key("Meta+a");
    await expect(details).toContainText("3 selected");
    await details.getByRole("button", { name: "Also close the gaps between universes", exact: true }).click();
    const closed = { ...three, "Dimmers 1": "1/101, 6", "Dimmers 2": "1/107, 6", "Dimmers 3": "1/113, 6", "Front bar": "1/121, 5" };
    await expectRig(closed, "Close gaps over the universes");
    await expectOutput({ ...inLine, ...fullFrom(1, 101, 112) }, "Close gaps over the universes");
    await expect(details.getByRole("button", { name: "Also close the gaps between universes", exact: true })).toHaveCount(0);
    await fieldOf(page, "First address").fill("1/301");
    await key("Enter");
    const rig = { ...three, "Dimmers 1": "1/301, 6", "Dimmers 2": "1/307, 6", "Dimmers 3": "1/313, 6", "Front bar": "1/121, 5" };
    await expectRig(rig, "a typed address for 3 fixtures");
    await expectOutput({ ...inLine, ...fullFrom(1, 301, 312) }, "a typed address for 3 fixtures");
    await pressUndo();
    await expectRig(closed, "1 Undo of the address");
    await fieldOf(page, "First address").fill("1/301");
    await key("Enter");
    await expectRig(rig, "the address again");

    // 10. The map. A press on the number of a universe, the address under the mouse, and the 3 sizes.
    await filter.fill("");
    await show("Map");
    const universe = (number: number) => map.getByRole("button", { name: `Universe ${number}`, exact: true });
    await universe(1).click();
    await expect(details).toContainText("7 selected");
    const place = await spotOf(page, 1, 75);
    await page.mouse.move(place.x, place.y);
    await expect(map).toContainText("1/75");
    for (const [size, channels] of [["L", 32], ["S", 512], ["M", 64]] as const) {
      await choiceOf(map, "Size", size).click();
      await expect(choiceOf(map, "Size", size)).toBeChecked();
      await fitted(page);
      const [pack, area] = [(await blockOf(page, "Dimmers 1", 301, 6).boundingBox())!, (await map.getByRole("group", { name: "Universe 1", exact: true }).boundingBox())!];
      expect(pack.width / area.width, `6 channels in the size ${size}`).toBeCloseTo(6 / channels, 2);
    }
    // With a type, the number of a universe is the place for the new fixtures. The first free place for 6 channels in universe 1 is after the moving heads.
    await search.fill("proel analogue");
    await typeOf("Proel", DIMMER).click();
    for (const [number, address] of [[3, "3/1"], [1, "1/43"]] as const) {
      await universe(number).click();
      await expect(fieldOf(page, "Address")).toHaveValue(address);
      await expect(details).toContainText(`Add at: ${address}`);
    }

    // 11. Remove of all fixtures asks 1 time. 1 Undo brings them back with their groups, and their values stay away.
    await show("List");
    await press("Mover 1");
    await key("Meta+a");
    expect(await commandsFor(() => key("Backspace")), "the question of Remove").toEqual([]);
    await expect(actionOf(page, "Confirm")).toBeFocused();
    await key("Backspace");
    await expect(rows).toHaveCount(0);
    await expectOutput({}, "no fixture");
    await pressUndo();
    await expectRig(rig, "Undo of Remove");
    await expectGroups({ Movers: [1, 3, 4], Front: [5, 7, 8] }, "Undo of Remove");
    await expectOutput(strobes(1, 15, 29), "Undo of Remove");
  });

  test("groups, copies and numbers: 2 people change a group at the same time and no change goes away, copies have the next names and numbers, the groups and the light of their fixture in each cue, all of them or none, and he sets the numbers from the names and before Add", async ({ page, engine: ENGINE, network }) => {
    const device = await network.plug("Strip");
    const expectOutput = await plugIn(ENGINE, device.address, [1]);
    const { press, rowOf, show } = listOf(page);
    const { quantity, search, typeOf } = libraryOf(page);
    const line = lineOf(page);
    const key = (name: string) => page.keyboard.press(name);
    const numbers = async () => (await query(ENGINE)).patch.map(({ number }) => number);
    const groups = async () => Object.fromEntries((await query(ENGINE)).groups.map(({ name, members }) => [name, members.map((member) => ("Fixture" in member ? member.Fixture.fixture : member)).sort()]));
    const rig = async () => (await query(ENGINE)).patch.map(({ name, universe, address }) => `${name}, ${universe}/${address}`);
    const WASH = { name: "Wash", maker: "Proel", model: DIMMER, mode: "6Ch Mode", at: { universe: 1, address: 1 }, quantity: 3 };
    expect(await send(ENGINE, { PatchMany: WASH })).toEqual({ Patched: { fixture: 1, fixtures: [1, 2, 3] } });
    expect(await send(ENGINE, { SetGroup: { name: "Front", members: [] } })).toBe("Accepted");
    await openDesk(page, ENGINE);
    await show("List");

    // The operator presses the group, and 2 other people change it at the same time.
    const front = groupIn(page, "Front");
    await press("Wash 1");
    await Promise.all([front.click(), ...[2, 3].map((fixture) => send(ENGINE, { AddToGroup: { group: "Front", fixtures: [fixture] } }))]);
    await afterEngine(groups, "3 people put 3 fixtures into Front").toEqual({ Wash: [1, 2, 3], Front: [1, 2, 3] });
    await expect(front).toHaveAttribute("aria-pressed", "true");
    await Promise.all([front.click(), ...[2, 3].map((fixture) => send(ENGINE, { RemoveFromGroup: { group: "Front", fixtures: [fixture] } }))]);
    await afterEngine(groups, "3 people take them out").toEqual({ Wash: [1, 2, 3], Front: [] });

    // A cue lights Wash 1. Its 2 copies have the same light in this cue.
    const fullFor = (...addresses: number[]) => Object.assign({}, ...addresses.map((address) => fullFrom(1, address, address + 5))) as Lit;
    expect(await send(ENGINE, { SetIntensity: { target: { Fixture: { fixture: 1 } }, intensity: FULL } })).toHaveProperty("Grabbed");
    expect(await send(ENGINE, "Record")).toHaveProperty("Started");
    await expectOutput(fullFor(1), "the cue lights Wash 1");
    const washes = ["Wash 1, 1/1", "Wash 2, 1/7", "Wash 3, 1/13"];
    const copy = async (address: string) => {
      await press("Wash 1");
      await quantity.fill("2");
      await actionOf(page, "Copy").click();
      await page.keyboard.type(address);
      await key("Enter");
    };
    await copy("1/101");
    await afterEngine(rig, "2 copies").toEqual([...washes, "Wash 4, 1/101", "Wash 5, 1/107"]);
    await expect(line).toContainText("Copied: Wash 4 to 5 · At: 1/101 to 1/107");
    for (const [name, number] of [["Wash 4", "4"], ["Wash 5", "5"]] as const) await expect(rowOf(name).getByRole("cell").first(), "the number of a copy").toHaveText(number);
    for (const name of ["Wash 4", "Wash 5"]) await expect(rowOf(name)).toHaveAttribute("aria-selected", "true");
    expect(await groups()).toEqual({ Wash: [1, 2, 3, 4, 5], Front: [] });
    await expectOutput(fullFor(1, 101, 107), "the cue lights the copies too");
    await key("Meta+z");
    await afterEngine(rig, "1 Undo of both copies").toEqual(washes);
    await expectOutput(fullFor(1), "1 Undo of both copies");

    // Universe 8 is the last one, and it has a place for only 1 copy there.
    await copy("8/507");
    await expect(line).toContainText("Free place from 8/507: none");
    expect(await rig(), "no copy when 1 of them has no place").toEqual(washes);

    // The names end in 101 to 103, so the desk offers these numbers. The light stays.
    await key("Escape");
    await press("Wash 1");
    await press("Wash 3", ["Shift"]);
    await fieldOf(page, "Names").fill("Wash 101");
    await key("Enter");
    const alsoNumbers = detailsOf(page).getByRole("button", { name: "Use 101 to 103 as the fixture numbers", exact: true });
    await afterEngine(rig, "the names go on from 101").toEqual(["Wash 101, 1/1", "Wash 102, 1/7", "Wash 103, 1/13"]);
    expect(await groups(), "the group has the name without the number").toEqual({ Wash: [1, 2, 3], Front: [] });
    await alsoNumbers.click();
    await afterEngine(numbers, "the numbers from the names").toEqual([101, 102, 103]);
    await expect(alsoNumbers).toHaveCount(0);
    await expectOutput(fullFor(1), "the cue after the new numbers");

    // The first number before Add. A used number says whose it is. The 2 new fixtures go to the first free channels, 1/19 and 1/25.
    await search.fill("proel analogue");
    await typeOf("Proel", DIMMER).click();
    await quantity.fill("2");
    const firstNumber = fieldOf(page, "First number");
    await expect(firstNumber).toHaveValue("104");
    await firstNumber.fill("102");
    await key("Enter");
    await expect(detailsOf(page)).toContainText("Number 102: used by Wash 102");
    await firstNumber.fill("201");
    await key("Enter");
    await actionOf(page, "Add").click();
    await afterEngine(numbers, "the numbers of the new fixtures").toEqual([101, 102, 103, 201, 202]);
    for (const number of [201, 202]) {
      const { fixture } = (await query(ENGINE)).patch.find((each) => each.number === number)!;
      expect(await send(ENGINE, { SetIntensity: { target: { Fixture: { fixture } }, intensity: FULL } })).toHaveProperty("Grabbed");
    }
    await expectOutput(fullFor(1, 19, 25), "the new fixtures at full");
  });

  // A pixel panel, and a patch from a table. More that the window must have:
  // - the button "File" at the top opens the dialog "File" with the button "Import a patch from a CSV file…". It opens the file selector of the browser (`<input type="file">`), and in the app the web view of macOS opens its own selector for it;
  // - the table can have a comma, a semicolon or a tab between its cells, and its first row has the titles: Number, Name, Address, Manufacturer, Type, Mode, Channels and Groups. The mode of a pixel panel is "32 x 10 RGBW / Bottom left / Same direction / Rows / Full pixels".
  //   When the mode is not in the type, the first mode with this number of channels counts. Each correct row comes in, all in 1 step of Undo, and the line says "Imported: 3 of 6 · Reasons: Fixture details";
  // - then Fixture details has the heading "Import a patch", the button "Close" and a row for each other fixture: "Not imported. " with the reason. A type that is not in the library can be another one:
  //   the button says "Select a fixture type", and after a press on a type "Use Generic RGBW". When the desk does not find the columns, he selects them in the lists "Column for Name", "Column for Address" and "Column for Type",
  //   and the button says "Import 1 row";
  // - the search finds the option "Pixel panel" with the words pixel, panel, LED, strip, matrix, wall and more, and with a size as "40x10", which also fills the fields. Fixture details then has the fields "Columns" and "Rows",
  //   the choices "Colour order" (RGB, GRB, BGR, RGBW, GRBW), "Split across universes" (Full rows, Full pixels, Fill each universe), "Start corner" (Top left, Top right, Bottom left, Bottom right), "Wire" (Snake, Same direction) and
  //   "Direction" (Rows, Columns), the picture "The path of the wire, with 1 colour for each universe", and a line for each universe: "Universe 2 128 pixels, 1 to 512". It starts with Same direction, RGBW, Full pixels, Top left and Rows. A panel of the show has the same;
  // - Add takes what is in the fields at the first press, also with no Enter before it. A wrong size stays in its field with the reason, and Add does nothing.
  test("New type: he writes a name and says what each channel does, finds the type under User fixtures and adds a fixture of it. Its fader gives the DMX value, the fixture and its cue follow a change of the channels, the type gets another name, and Undo takes back a new type", async ({ page, engine: ENGINE, network }) => {
    const device = await network.plug("Strip");
    const expectOutput = await plugIn(ENGINE, device.address, [1]);
    const { library, typeOf } = libraryOf(page);
    const details = detailsOf(page);
    const does = (channel: number) => details.getByRole("group", { name: "Channels of the type", exact: true }).getByRole("combobox", { name: new RegExp(`^Function of channel ${channel}\\b`) });
    const setDoes = async (channel: number, name: string) => {
      await does(channel).click();
      await page.getByRole("option", { name, exact: true }).click();
      await expect(does(channel)).toContainText(name);
    };
    await openDesk(page, ENGINE);
    await showLayout(page, "Patch");

    // 1. The name field of the new type is open. The type has a dimmer, and 3 more channels for red, green and blue.
    await library.getByRole("button", { name: "New type", exact: true }).click();
    const name = fieldOf(page, "Name of the type");
    await expect(name).toBeFocused();
    await name.fill("Old wash");
    await name.press("Enter");
    for (const [at, colour] of ["Red", "Green", "Blue"].entries()) {
      await details.getByRole("button", { name: "+ Channel", exact: true }).click();
      await setDoes(at + 2, colour);
    }
    await afterEngine(async () => (await query(ENGINE)).types, "the type is in the show").toEqual([{ id: 1, name: "Old wash", kind: "Color Changer", channels: ["Dimmer", "Red", "Green", "Blue"].map((does) => ({ does })) }]);

    // 2. It is the first type of the library, and a fixture of it goes to 1/1.
    await expect(library.getByRole("button", { name: /^User fixtures/ })).toHaveAttribute("aria-expanded", "true");
    await typeOf("User fixtures", "Old wash").dblclick();
    await afterEngine(async () => (await query(ENGINE)).patch.map(({ name, model, universe, address, channels }) => ({ name, model, universe, address, channels })), "the fixture").toEqual([{ name: "Old wash", model: "Old wash", universe: 1, address: 1, channels: 4 }]);

    // 3. Red, and the fader Intensity at full: the dimmer is the channel 1 and red is the channel 2.
    expect(await send(ENGINE, { SetColour: { target: { Fixture: { fixture: 1 } }, red: FULL, green: 0, blue: 0 } })).toHaveProperty("Grabbed");
    await showLayout(page, "Programmer");
    await widgetOf(page, "Channels").getByRole("slider", { name: "Intensity", exact: true }).press("End");
    await expectOutput({ "1/1": 255, "1/2": 255 }, "the fader of the made type");

    // 4. The type gets its dimmer on a new channel 5. The fixture follows and keeps its values.
    await showLayout(page, "Patch");
    await setDoes(1, "Not used");
    await details.getByRole("button", { name: "+ Channel", exact: true }).click();
    await setDoes(5, "Dimmer");
    await expect(blockOf(page, "Old wash", 1, 5)).toBeVisible();
    await expectOutput({ "1/2": 255, "1/5": 255 }, "the values after the change of the channels");

    // 5. A cue has this light. Red goes from the channel 2 to the channel 1, and the cue follows.
    expect(await send(ENGINE, "Record")).toHaveProperty("Started");
    await showLayout(page, "Patch");
    await setDoes(2, "Not used");
    await setDoes(1, "Red");
    await expectOutput({ "1/1": 255, "1/5": 255 }, "the cue after the change of the channels");

    // 6. Another name of the type. The library and the fixture have it, and the light stays.
    await name.fill("Club wash");
    await name.press("Enter");
    await expect(typeOf("User fixtures", "Club wash")).toBeVisible();
    await expect(typeOf("User fixtures", "Old wash")).toHaveCount(0);
    const models = async () => (await query(ENGINE)).patch.map(({ model }) => model);
    await afterEngine(models, "the type of the fixture").toEqual(["Club wash"]);
    await expectOutput({ "1/1": 255, "1/5": 255 }, "the cue after the new name");

    // 7. 1 Undo takes back a second new type, and the first one stays.
    const names = async () => (await query(ENGINE)).types.map(({ name }) => name);
    await library.getByRole("button", { name: "New type", exact: true }).click();
    await afterEngine(names, "a second new type").toEqual(["Club wash", "New type"]);
    await widgetOf(page, "Undo and Redo").getByRole("button", { name: "Undo", exact: true }).click();
    await afterEngine(names, "1 Undo of New type").toEqual(["Club wash"]);
    await expect(typeOf("User fixtures", "New type")).toHaveCount(0);
    await expect(typeOf("User fixtures", "Club wash")).toBeVisible();
  });

  test("a patch from a table, and a pixel panel: wrong rows of the table say why, Add takes the size of the panel at the first press, a size above the limit says why, and 1 pixel follows each change of the wire, of the split and of the colour order", async ({ page, engine: ENGINE, network }) => {
    const device = await network.plug("Strip");
    const expectOutput = await plugIn(ENGINE, device.address, [1, 2, 3, 4]);
    const fullAt = async (fixture: number) => expect(await send(ENGINE, { SetIntensity: { target: { Fixture: { fixture } }, intensity: FULL } })).toHaveProperty("Grabbed");
    const expectRig = (rig: Record<string, string>, why: string) =>
      afterEngine(async () => Object.fromEntries((await query(ENGINE)).patch.map(({ name, universe, address, mode }) => [name, `${universe}/${address}, ${mode}`])), why).toEqual(rig);
    /** The pixel in column 11 of row 6 of the panel `fixture`, in red. The pixels are lights, row by row from the top left: with 32 columns it is the light 5 × 32 + 11 = 171 of the panel. */
    const redPixel = async (fixture: number) => {
      const light = (await query(ENGINE)).patch.find((each) => each.fixture === fixture)!.first + 170;
      expect(await send(ENGINE, { SetColour: { target: { Light: { light } }, red: FULL, green: 0, blue: 0 } })).toHaveProperty("Grabbed");
      expect(await send(ENGINE, { SetIntensity: { target: { Light: { light } }, intensity: FULL } })).toHaveProperty("Grabbed");
    };
    const { search, types, typeOf, library } = libraryOf(page);
    const { map, show } = listOf(page);
    const details = detailsOf(page);
    const key = (name: string) => page.keyboard.press(name);
    const pressUndo = () => widgetOf(page, "Undo and Redo").getByRole("button", { name: "Undo", exact: true }).click();
    const commandsFor = async (act: () => Promise<void>) =>
      (await sentBy(page, async () => {
        await act();
        await settled(page);
      })).map(nameOf);
    const importTable = async (name: string, lines: string[]) => {
      await page.getByRole("button", { name: "File", exact: true }).click();
      const chooser = page.waitForEvent("filechooser");
      await page.getByRole("dialog", { name: "File", exact: true }).getByRole("button", { name: "Import a patch from a CSV file…", exact: true }).click();
      await (await chooser).setFiles({ name, mimeType: "text/csv", buffer: Buffer.from(lines.join("\r\n")) });
    };

    await openDesk(page, ENGINE);
    await recordCommands(page);

    // 1. A table with 6 rows, and 3 of them are correct. The pixel of the panel: its wire starts at the bottom left and each row starts at the left. The row 6 from the top is the fifth one from the bottom, so 4 × 32 + 10 = 138 pixels are before it.
    // With 4 channels for each pixel it starts 552 channels after 2/1: 3/41.
    await importTable("Club.csv", [
      "Number,Name,Address,Manufacturer,Type,Mode,Channels,Groups",
      '1,Front 1,1/101,Proel,Analogue Dimmer 6Ch,6Ch Mode,6,"Front, All dimmers"',
      "2,Front 2,1/107,Proel,Analogue Dimmer 6Ch,1Ch Group Mode,1,Front",
      "3,LED wall,2/1,,Pixel panel,32 x 10 RGBW / Bottom left / Same direction / Rows / Full pixels,1280,",
      "4,Broken,1/700,Proel,Analogue Dimmer 6Ch,6Ch Mode,6,",
      "5,Old PAR,1/200,NoName,Par 64,4ch,4,",
      "6,On top,1/103,Proel,Analogue Dimmer 6Ch,6Ch Mode,6,",
    ]);
    await expect(lineOf(page)).toContainText("Imported: 3 of 6 · Reasons: Fixture details");
    const imported = { "Front 1": "1/101, 6Ch Mode", "Front 2": "1/107, 1Ch Group Mode", "LED wall": "2/1, 32 columns, 10 rows" };
    await expectRig(imported, "the correct rows");
    // The column Groups of the panel is empty, so the panel is in no group.
    const groups = async () => Object.fromEntries((await query(ENGINE)).groups.map(({ name, members }) => [name, members.map((member) => ("Fixture" in member ? member.Fixture.fixture : member))]));
    await afterEngine(groups, "the groups of the table").toEqual({ Front: [1, 2], "All dimmers": [1] });
    for (const fixture of [1, 2]) await fullAt(fixture);
    await redPixel(3);
    await expectOutput({ ...fullFrom(1, 101, 107), "3/41": 255 }, "the imported fixtures");
    await expect(details.getByRole("heading", { name: "Import a patch", exact: true })).toBeVisible();
    const lineIn = (name: string) => details.getByRole("row").filter({ hasText: name });
    await expect(lineIn("Broken")).toContainText("Not imported: Address: 1/700 not valid · Example: 3/100");
    await expect(lineIn("Old PAR")).toContainText("Not imported: Type not in library: NoName Par 64");
    await expect(lineIn("On top")).toContainText("Not imported: Channels: used by Front 1");

    // Another type for the one that the library does not have. A new fixture of it has 5 channels, but the row says 4: the first mode with 4 channels is RGBW, with red as its first channel and no dimmer.
    await expect(lineIn("Old PAR").getByRole("button", { name: "Select a fixture type", exact: true })).toHaveAttribute("aria-disabled", "true");
    await search.fill("generic rgbw");
    await typeOf("Generic", "Generic RGBW").click();
    await lineIn("Old PAR").getByRole("button", { name: "Use Generic RGBW", exact: true }).click();
    await expectRig({ ...imported, "Old PAR": "1/200, RGBW" }, "another type for a row");
    expect(await send(ENGINE, { SetColour: { target: { Fixture: { fixture: 4 } }, red: FULL, green: 0, blue: 0 } })).toHaveProperty("Grabbed");
    await fullAt(4);
    await expectOutput({ ...fullFrom(1, 101, 107), "3/41": 255, "1/200": 255 }, "another type for a row");
    await details.getByRole("button", { name: "Close", exact: true }).click();
    await expect(details.getByRole("heading", { name: "Import a patch", exact: true })).toHaveCount(0);
    await undoOfPatch(page, ENGINE);
    await expectRig(imported, "Undo of the other type");

    // The table that goes out has the same rows as the one that came in, by address, and the group that the engine gave the panel.
    const table = [
      "Number,Name,Address,Manufacturer,Type,Mode,Channels,Groups",
      '1,Front 1,1/101,Proel,Analogue Dimmer 6Ch,6Ch Mode,6,"Front, All dimmers"',
      "2,Front 2,1/107,Proel,Analogue Dimmer 6Ch,1Ch Group Mode,1,Front",
      "3,LED wall,2/1,,Pixel panel,32 x 10 RGBW / Bottom left / Same direction / Rows / Full pixels,1280,",
    ];
    const pressFile = async (name: string) => {
      await page.getByRole("button", { name: "File", exact: true }).click();
      await page.getByRole("dialog", { name: "File", exact: true }).getByRole("button", { name, exact: true }).click();
    };
    const download = page.waitForEvent("download");
    await pressFile("Export the patch as a CSV file…");
    const file = await download;
    expect(file.suggestedFilename()).toBe("new, patch.csv");
    expect(readFileSync(await file.path(), "utf8")).toBe(`\ufeff${table.join("\r\n")}`);
    await expect(lineOf(page)).toContainText("new, patch.csv: 3 fixtures");

    // On the paper: only the table, and what a real fixture still has.
    await page.evaluate(() => { window.print = () => { document.body.dataset.printed = ""; }; });
    await pressFile("Print the patch…");
    await expect(page.locator("body[data-printed]"), "the window prints").toHaveCount(1);
    const paper = page.getByRole("region", { name: "Printed patch", exact: true });
    await expect(paper, "the screen does not show the paper").toHaveCount(0);
    await page.emulateMedia({ media: "print" });
    await expect(paper.getByRole("heading", { name: "new", exact: true })).toBeVisible();
    await expect(paper.getByRole("row")).toHaveText([/^Number\s*Name\s*Address\s*Was\s*Manufacturer/, /^1\s*Front 1\s*1\/101/, /^2\s*Front 2\s*1\/107/, /^3\s*LED wall\s*2\/1/]);
    await expect(page.getByRole("main"), "the desk is not on the paper").toBeHidden();
    await page.emulateMedia({ media: null });

    await undoOfPatch(page, ENGINE);
    await expectRig({}, "1 Undo of the import");
    await afterEngine(groups, "1 Undo of the import").toEqual({});
    await importTable("new, patch.csv", table);
    await expect(lineOf(page)).toContainText("Imported: 3 of 3");
    await expectRig(imported, "the exported table comes in again");

    // The numbers. A row with a number that is in use comes in with the next free one. He then types another number, and selects the fixture by it.
    const numbers = async () => Object.fromEntries((await query(ENGINE)).patch.map(({ name, number }) => [name, number]));
    await importTable("More.csv", ["Number,Name,Address,Type,Mode", "1,Front 3,1/120,Analogue Dimmer 6Ch,1Ch Group Mode"]);
    await expect(details).toContainText("Number 1: used · New number: 4");
    await details.getByRole("button", { name: "Close", exact: true }).click();
    await afterEngine(numbers, "a number that is in use").toEqual({ "Front 1": 1, "Front 2": 2, "LED wall": 3, "Front 3": 4 });
    await fieldOf(page, "Number").fill("1");
    await key("Enter");
    await expect(details).toContainText("Number 1: used by Front 1");
    await fieldOf(page, "Number").fill("101");
    await key("Enter");
    await afterEngine(numbers, "a typed number").toEqual({ "Front 1": 1, "Front 2": 2, "LED wall": 3, "Front 3": 101 });
    await showLayout(page, "Programmer");
    const byNumber = widgetOf(page, "Selection").getByRole("textbox", { name: "Select fixtures by their numbers" });
    await byNumber.fill("101");
    await byNumber.press("Enter");
    await widgetOf(page, "Channels").getByRole("slider", { name: "Intensity", exact: true }).press("End");
    await expectOutput({ "1/120": 255 }, "the fixture with the number 101 at full");
    await showLayout(page, "Patch");
    await undoOfPatch(page, ENGINE);
    await afterEngine(numbers, "Undo of the number").toEqual({ "Front 1": 1, "Front 2": 2, "LED wall": 3, "Front 3": 4 });
    await undoOfPatch(page, ENGINE);
    await expectRig(imported, "Undo of the second import");
    await undoOfPatch(page, ENGINE);
    await expectRig({}, "Undo of the exported table");

    // Titles that the desk does not know: he selects the columns.
    await importTable("Lampen.csv", ["Lampe;Kanal;Modell", "Links;1/1;Analogue Dimmer 6Ch"]);
    await expect(lineOf(page)).toContainText("Columns: select in Fixture details");
    for (const [field, title] of [["Name", "Lampe"], ["Address", "Kanal"], ["Type", "Modell"]] as const) {
      await details.getByRole("combobox", { name: new RegExp(`^Column for ${field}`) }).click();
      await page.getByRole("option", { name: new RegExp(`^${title}`) }).click();
    }
    await details.getByRole("button", { name: "Import 1 row", exact: true }).click();
    await expectRig({ Links: "1/1, 6Ch Mode" }, "a table with other titles");
    await pressUndo();
    await expectRig({}, "Undo of the second table");

    // 2. The size in the search fills the fields. A size above the limit: Add does nothing, and the reason is at the field.
    await show("Map");
    await search.fill("40x10");
    await expect(types).toHaveCount(1);
    const panel = library.getByRole("option", { name: "Pixel panel", exact: true });
    await panel.click();
    await expect(details.getByRole("heading", { name: "Pixel panel", exact: true })).toBeVisible();
    await expect(fieldOf(page, "Columns")).toHaveValue("40");
    await expect(fieldOf(page, "Rows")).toHaveValue("10");
    for (const [label, option] of [["Colour order", "RGBW"], ["Split across universes", "Full pixels"], ["Start corner", "Top left"], ["Wire", "Same direction"], ["Direction", "Rows"]] as const) await expect(choiceOf(details, label, option), label).toBeChecked();
    await fieldOf(page, "Address").fill("2/1");
    await key("Enter");
    // 1024 × 10 is 10240 pixels.
    for (const [columns, why] of [["2000", "1 to 1024"], ["1024", "At most 8192 pixels"]] as const) {
      await fieldOf(page, "Columns").fill(columns);
      const add = await middleOf(actionOf(page, "Add"));
      expect(await commandsFor(() => page.mouse.click(add.x, add.y)), `Add with ${columns} columns`).toEqual([]);
      await expect(details).toContainText(why);
      await expect(fieldOf(page, "Columns")).toHaveValue(columns);
      await expect(fieldOf(page, "Columns")).toHaveAttribute("aria-invalid", "true");
    }
    await expectRig({}, "a size above the limit");

    // Add at the first press, with the keyboard still in the field: 32 × 10 pixels with 4 channels are 1280 channels, so universe 2 and 3, and 4/1 to 4/256.
    await fieldOf(page, "Columns").fill("32");
    await actionOf(page, "Add at 2/1").click();
    const block = map.getByRole("option", { name: "Pixel panel, 2/1, 1280 channels", exact: true });
    await expect(block).toHaveAttribute("aria-selected", "true");
    await expectRig({ "Pixel panel": "2/1, 32 columns, 10 rows" }, "Add at the first press");
    await expect(choiceOf(details, "Wire", "Same direction"), "the wire is in view").toBeInViewport();
    for (const text of ["Universe 2 128 pixels, 1 to 512", "Universe 3 128 pixels, 1 to 512", "Universe 4 64 pixels, 1 to 256"]) await expect(details).toContainText(text);
    await fieldOf(page, "Name").fill("LED wall");
    await key("Enter");
    await expectRig({ "LED wall": "2/1, 32 columns, 10 rows" }, "the name of the panel");

    // 3. The pixel in column 11 of row 6 follows each change. `before` is the number of pixels before it on the wire. With 4 channels for a pixel, 128 of them are in a universe.
    // A new panel has the wire Same direction: before = 5 × 32 + 10 = 170, and 170 × 4 = 680 channels after 2/1 is 3/169.
    const wire = details.getByRole("img", { name: "The path of the wire, with 1 colour for each universe", exact: true });
    await expect(wire).toBeVisible();
    /** The first 2 pixels on the wire and the last one, as "column/row" from the top left, read from the line in the picture. The line goes through each pixel at the middle of its width. */
    const wireNow = () => wire.locator("path.w-line").evaluate((line) => {
      const pixels = line.getAttribute("d")!.slice(1).split("L").map((point) => point.split(" ").map((part) => Math.floor(Number(part)) + 1).join("/"));
      return [pixels[0], pixels[1], pixels.at(-1)].join(", ");
    });
    await expect.poll(wireNow, "each row of the wire starts at the left").toBe("1/1, 2/1, 32/10");
    await redPixel(1);
    await expectOutput({ "3/169": 255 }, "the pixel on the wire of a new panel");
    const changes: Array<[label: string, option: string, at: string, way: string, why: string]> = [
      ["Wire", "Snake", "3/213", "1/1, 2/1, 1/10", "row 10 goes back to the left, and the sixth row too: before = 5 × 32 + 21 = 181"],
      ["Wire", "Same direction", "3/169", "1/1, 2/1, 32/10", "each row starts at the left: before = 170"],
      ["Start corner", "Top right", "3/213", "32/1, 31/1, 1/10", "each row starts at the right: before = 160 + 21"],
      ["Start corner", "Bottom right", "3/85", "32/10, 31/10, 1/1", "from the bottom it is in the fifth row: before = 128 + 21 = 149"],
      ["Start corner", "Bottom left", "3/41", "1/10, 2/10, 32/1", "before = 128 + 10 = 138"],
      ["Start corner", "Top left", "3/169", "1/1, 2/1, 32/10", "as before"],
      ["Direction", "Columns", "2/421", "1/1, 1/2, 32/10", "10 columns with 10 pixels are before its column: before = 100 + 5 = 105"],
      ["Direction", "Rows", "3/169", "1/1, 2/1, 32/10", "as before"],
      ["Colour order", "GRBW", "3/170", "1/1, 2/1, 32/10", "red is the second channel of a pixel"],
      ["Colour order", "RGB", "3/1", "1/1, 2/1, 32/10", "170 full pixels with 3 channels are in universe 2, and 2/511 and 2/512 are free"],
      ["Split across universes", "Fill each universe", "2/511", "1/1, 2/1, 32/10", "170 × 3 = 510 channels are before it, and it uses 2/511, 2/512 and 3/1"],
      ["Split across universes", "Full rows", "3/31", "1/1, 2/1, 32/10", "5 rows with 96 channels are in universe 2, and the sixth row starts at 3/1"],
      ["Colour order", "BGR", "3/33", "1/1, 2/1, 32/10", "red is the third channel of a pixel"],
    ];
    for (const [label, option, at, way, why] of changes) {
      await choiceOf(details, label, option).click();
      await expect(choiceOf(details, label, option)).toBeChecked();
      await expectOutput({ [at]: 255 }, `${label} ${option}: ${why}`);
      await expect.poll(wireNow, `the picture of the wire after ${label} ${option}`).toBe(way);
      if (option === "Fill each universe") await expect(details).toContainText("Last pixel: continues in the next universe");
      if (option === "Full rows") for (const text of ["Universe 2 160 pixels, 1 to 480", "Universe 3 160 pixels, 1 to 480"]) await expect(details).toContainText(text);
    }
    await pressUndo();
    await expect(choiceOf(details, "Colour order", "RGB")).toBeChecked();
    await expectOutput({ "3/31": 255 }, "Undo of the colour order");

    // Another size of a panel of the show releases its values: 16 × 10 pixels with 3 channels.
    await fieldOf(page, "Columns").fill("16");
    await key("Enter");
    await expect(map.getByRole("option", { name: "LED wall, 2/1, 480 channels", exact: true })).toHaveCount(1);
    await expectOutput({}, "another size");

    // 4. A second panel with a drag from the library, with the size from the search: 8 × 8 pixels with 4 channels.
    await search.fill("8x8");
    await drag(page, await middleOf(panel), await spotOf(page, 4, 1));
    await expect(map.getByRole("option", { name: "Pixel panel, 4/1, 256 channels", exact: true })).toHaveAttribute("aria-selected", "true");
    await expectRig({ "LED wall": "2/1, 16 columns, 10 rows", "Pixel panel": "4/1, 8 columns, 8 rows" }, "a panel with a drag");
    // Red is the first of the 4 channels of each pixel.
    expect(await send(ENGINE, { SetColour: { target: { Fixture: { fixture: 2 } }, red: FULL, green: 0, blue: 0 } })).toHaveProperty("Grabbed");
    await fullAt(2);
    await expectOutput(Object.fromEntries(Array.from({ length: 64 }, (_, pixel) => [`4/${pixel * 4 + 1}`, 255])), "the second panel in red");

    // 5. With no address from the operator, Add puts each panel on an empty universe, where Fixture details said it.
    for (const [name, address] of [["Pixel panel 2", "1/1"], ["Pixel panel 3", "3/1"]]) {
      await panel.click();
      await expect(details).toContainText(`Add at: ${address}`);
      await actionOf(page, "Add").click();
      await expect(map.getByRole("option", { name: `${name}, ${address}, 256 channels`, exact: true })).toHaveAttribute("aria-selected", "true");
    }
  });
});

// The keys of the new window. Each widget is 1 stop for Tab, but Tab goes through its text fields first, as in Fixture details. The widgets come from the left to the right, and the dock is the last one. After the dock comes the first widget again, and Shift and Tab goes the other way.
// In a widget the frame starts at the selected thing, else at the one that had it last, else at the first one. The test sees the frame as the keyboard focus with the line of `:focus-visible` (`expectFrame`).
// | The operator presses | The frame is then on, and Enter uses it |
// |---|---|
// | Command K | the search box "Search the library", with its text selected. A collapsed library opens. A letter goes into the text and is no command, but Command B works |
// | an arrow down in the search | the first result, which is then selected. The arrows go through the results |
// | Enter in the search or on a type | the text field "Quantity", with its text selected |
// | Enter in Quantity | Quantity: the new fixture is there, and the next Enter adds 1 more |
// | a digit, not in a field | Quantity, with this digit, while a type is selected. While fixtures are selected: the address in Fixture details. On a slider: the text field "Type a number" over it, and Enter gives the number to the slider, which has the frame again |
// | Tab or Shift and Tab to the DMX map | the selected fixture. An arrow goes to the nearest fixture in this direction, and also selects it. With none there, left and right go to the next line. At the first fixture an arrow left changes nothing |
// | M | the fixture, as before. The text field "New address" is in the place of Quantity while Move or Place waits |
// | a digit while Move waits | "New address", with this digit. The button says where the fixtures go, also from a used address. Enter moves them there, and then the frame is on the fixture again |
// | Backspace on a fixture | nothing: the fixture is gone. Enter does nothing then |
// | a press with the mouse | nothing. The first arrow starts at the selected thing |
test("patch, move and remove a fixture with no mouse: each key goes to the control with the frame, and the light follows. The arrows, Tab and Command K work in each grid, and a press with the mouse leaves no frame", async ({ page, engine: ENGINE, network }) => {
  const device = await network.plug("Strip");
  expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: device.address, color: "Rgbw" } }, universes: [1], rate: null } })).toBe("Accepted");
  const fullAt = async (fixture: number) => expect(await send(ENGINE, { SetIntensity: { target: { Fixture: { fixture } }, intensity: FULL } })).toHaveProperty("Grabbed");
  const expectOutput = (lit: Lit, why: string) => afterEngine(() => litAt(ENGINE, OUTPUT, [1]), why).toEqual({ first: 1, full: true, lit });
  /** The output with the UV wash at 1/27 and the 6 dimmers from `address` on, all at full. */
  const withDimmer = (address: number): Lit => ({ ...outputWith(27), ...Object.fromEntries([0, 1, 2, 3, 4, 5].map((channel) => [`1/${address + channel}`, 255])) });
  const commandsFor = async (act: () => Promise<void>) =>
    (await sentBy(page, async () => {
      await act();
      await settled(page);
    })).map(nameOf);
  const { library, search, types, typeOf, quantity } = libraryOf(page);
  const map = widgetOf(page, "DMX map");
  const dock = page.getByRole("group", { name: "Dock", exact: true });
  const newAddress = lineOf(page).getByRole("textbox", { name: "New address", exact: true });
  const key = (name: string) => page.keyboard.press(name);
  /** The fixture `block` has the frame, and it is the only selected one. */
  const expectAtFixture = async (block: Locator, why: string) => {
    await expectFrame(block, why);
    await expect(block, why).toHaveAttribute("aria-selected", "true");
    await expect(map.getByRole("option", { selected: true }), why).toHaveCount(1);
  };

  await fullAt(UV_WASH);
  await openDesk(page, ENGINE);
  await recordCommands(page);
  await expectOutput(outputWith(27), "at the start");
  await expectNoFrame(page, "at the start");

  // 1. Command K, and a text that ends with the key of Move. The letters are in the text, and Move does not say that no fixture is selected. Command B works in the field.
  await key("Meta+k");
  await expectFrame(search, "after Command K");
  await page.keyboard.type("proel dim");
  await expect(search).toHaveValue("proel dim");
  await expect(lineOf(page)).not.toContainText("Move: Select a fixture");
  for (const [lit, why] of [[outputWith(), "Command B in the search"], [outputWith(27), "Command B again"]] as const) {
    await key("Meta+b");
    await expectOutput(lit, why);
    await expectFrame(search, why);
    await expect(search).toHaveValue("proel dim");
  }

  // 2. The type, Quantity, and Enter. The first free place for 6 channels is 1/88: before it, only 1/24 and 1/80 are free.
  const dimmerType = typeOf("Proel", DIMMER);
  await expect(dimmerType).toHaveCount(1);
  await key("ArrowDown");
  await expectFrame(dimmerType, "after an arrow down in the search");
  await expect(dimmerType).toHaveAttribute("aria-selected", "true");
  await key("Enter");
  await expectFrame(quantity, "after Enter on the type");
  await key("Enter");
  const dimmerAt = (address: number) => blockOf(page, DIMMER, address, 6);
  await expect(dimmerAt(88)).toHaveAttribute("aria-selected", "true");
  await expectCovers(page, dimmerAt(88), 88, "the new fixture", 6);
  await expectFrame(quantity, "after Enter in Quantity");
  await expectOutput(outputWith(27), "a new fixture rests at 0");
  const dimmer = (await query(ENGINE)).patch.find(({ universe, address }) => universe === 1 && address === 88)!.fixture;
  await fullAt(dimmer);
  await expectOutput(withDimmer(88), "the new fixture at full");

  // 3. Move with a typed address. The Strobe uses 1/83: before Enter, Move says this and the next free address. Then he types a free one.
  await key("Shift+Tab");
  await expectFrameIn(detailsOf(page), "after Shift and Tab from Quantity");
  await key("Shift+Tab");
  await expectAtFixture(dimmerAt(88), "after Shift and Tab");
  await key("m");
  await expect(actionOf(page, "Move")).toHaveAttribute("aria-pressed", "true");
  await expectAtFixture(dimmerAt(88), "after M");
  await page.keyboard.type("1/83");
  await expectFrame(newAddress, "after the first digit");
  await expect(newAddress).toHaveValue("1/83");
  await expect(actionOf(page, "Move to 1/88")).toContainText("1/83 is used");
  await expectOutput(withDimmer(88), "with a used address in the field");
  await key("Meta+a");
  await page.keyboard.type("1/200");
  await expect(newAddress).toHaveValue("1/200");
  expect(await commandsFor(() => key("Enter"))).toEqual(["Move"]);
  await expectAtFixture(dimmerAt(200), "after Enter in New address");
  await expectCovers(page, dimmerAt(200), 200, "the moved fixture", 6);
  await expect(actionOf(page, "Move")).toHaveAttribute("aria-pressed", "false");
  await expect(newAddress).toHaveCount(0);
  await expectOutput(withDimmer(200), "the moved fixture");
  // Copy from a used address says the same before the press. Escape ends it, and the fixture has the frame again.
  await key("c");
  await page.keyboard.type("1/83");
  await expect(actionOf(page, "Copy to 1/88")).toContainText("1/83 is used");
  expect(await commandsFor(() => key("Escape")), "Escape on Copy").toEqual([]);
  await expectAtFixture(dimmerAt(200), "after Escape on Copy");

  // 4. Remove.
  expect(await commandsFor(() => key("Backspace"))).toEqual(["Unpatch"]);
  await expect(dimmerAt(200)).toHaveCount(0);
  await expectOutput(outputWith(27), "after Remove");
  await expectNoFrame(page, "after Remove");
  expect(await commandsFor(() => key("Enter")), "Enter with no frame").toEqual([]);

  // 5. A digit goes into Quantity: 2 fixtures, at 1/88 and 1/94. Backspace takes both away with 1 command.
  await key("Meta+k");
  await expectFrame(search, "after Command K again");
  await key("ArrowDown");
  await expectFrame(dimmerType, "on the selected type");
  await key("2");
  await expectFrame(quantity, "after a digit");
  await expect(quantity).toHaveValue("2");
  await key("Enter");
  await expect(lineOf(page)).toContainText(`${DIMMER} 1 to 2`);
  for (const [number, address] of [[1, 88], [2, 94]] as const) await expect(blockOf(page, `${DIMMER} ${number}`, address, 6)).toHaveAttribute("aria-selected", "true");
  await expect(quantity).toHaveValue("1");
  await key("Shift+Tab");
  await expectFrameIn(detailsOf(page), "after Shift and Tab with 2 selected fixtures");
  await key("Shift+Tab");
  await expectFrameIn(map, "after Shift and Tab from the details of 2 fixtures");
  expect(await commandsFor(() => key("Backspace"))).toEqual(["Unpatch"]);
  await expect(map.getByRole("option", { name: DIMMER })).toHaveCount(0);

  // 6. The arrows in a list: 2 results. The new text replaces the old one.
  await key("Meta+k");
  await page.keyboard.type("martin rush");
  await expect(search).toHaveValue("martin rush");
  await expect(types).toHaveCount(2);
  const [profile, wash] = [typeOf("Martin", "Rush MH5 Profile"), typeOf("Martin", "Rush MH6 Wash")];
  for (const [arrow, type] of [["ArrowDown", profile], ["ArrowDown", wash], ["ArrowUp", profile]] as const) {
    await key(arrow);
    await expectFrame(type, `after ${arrow} in the results`);
    await expect(library.getByRole("option", { selected: true })).toHaveCount(1);
    await expect(type).toHaveAttribute("aria-selected", "true");
  }

  // 7. He presses Blackout 2 times with the mouse: it has no frame, so Enter does not press it again. Enter adds the selected fixture type, as in the mockup.
  const blackout = widgetOf(page, "Blackout").getByRole("button", { name: "Blackout", exact: true });
  for (const on of ["true", "false"]) {
    await blackout.click();
    await expect(blackout).toHaveAttribute("aria-pressed", on);
  }
  await expectNoFrame(page, "after a press on Blackout with the mouse");
  expect(await commandsFor(() => key("Enter")), "Enter after a press with the mouse").toEqual(["PatchMany"]);
  await expect(blackout).toHaveAttribute("aria-pressed", "false");
  expect(await commandsFor(() => key("Meta+z"))).toEqual(["Undo"]);

  // He presses the UV wash with the mouse: no frame. The first arrow starts there. The Mover is over the Strobe: the Mover is the only fixture above the channels 81 to 87, which are in the second line.
  // From the Ball, no fixture is at the right in its line, so the arrow goes to the next line.
  await pressSpotOf(page)(27);
  await expect(blockAt(page, 27)).toHaveAttribute("aria-selected", "true");
  await expectNoFrame(page, "after a press with the mouse");
  const [mover, haze, ball, strobe] = [blockOf(page, "Mover", 1, 23), blockOf(page, "Haze", 25, 2), blockOf(page, "Ball", 31, 49), blockOf(page, "Strobe", 81, 7)];
  for (const [arrow, block, name] of [
    ["ArrowLeft", haze, "Haze"], ["ArrowLeft", mover, "Mover"], ["ArrowLeft", mover, "Mover"], ["ArrowDown", strobe, "Strobe"], ["ArrowUp", mover, "Mover"],
    ["ArrowRight", haze, "Haze"], ["ArrowRight", blockAt(page, 27), "UV wash"], ["ArrowRight", ball, "Ball"], ["ArrowRight", strobe, "Strobe"],
  ] as const) {
    await key(arrow);
    await expectAtFixture(block, `after ${arrow} to ${name}`);
    await expect(lineOf(page)).toContainText(name);
  }

  // 8. Tab: the DMX map, Fixture details, the dock, the fixture library, and back. In the dock he goes to Blackout and to the Grand Master. 50 % of 255 is 128, as the level is round(50 × 255 / 100) = 128.
  /** Presses `arrow` until `control` has the frame. Each press goes to the next control of the line, so it ends after the controls of the dock. */
  const arrowTo = async (arrow: string, control: Locator, why: string) => {
    for (let left = await dock.getByRole("button").count() + 1; left > 0 && !(await control.evaluate((element) => element === document.activeElement)); left--) await key(arrow);
    await expectFrame(control, why);
  };
  await key("Tab");
  await expectFrame(fieldOf(page, "Name"), "after Tab from the DMX map");
  await key("Tab");
  await expectFrame(fieldOf(page, "Address"), "after Tab in Fixture details");
  await key("Tab");
  await expectFrame(fieldOf(page, "Number"), "after Tab from the address");
  await key("Tab");
  await expectFrameIn(dock, "after Tab from the last field of Fixture details");
  await key("ArrowDown");
  await arrowTo("ArrowLeft", blackout, "at the left end of the dock");
  for (const [on, lit] of [["true", outputWith()], ["false", outputWith(27)]] as const) {
    await key("Enter");
    await expect(blackout).toHaveAttribute("aria-pressed", on);
    await expectOutput(lit, `Enter on Blackout: ${on}`);
    await expectFrame(blackout, "after Enter on Blackout");
  }
  const master = widgetOf(page, "Grand Master").getByRole("slider", { name: "Grand Master", exact: true });
  await arrowTo("ArrowRight", master, "at the right end of the dock");
  await expect(master, "the arrows did not change it").toHaveAttribute("aria-valuenow", "100");
  // The Grand Master lies, so an arrow to the side changes it.
  for (const [arrow, percent] of [["ArrowLeft", "99"], ["ArrowRight", "100"]] as const) {
    await key(arrow);
    await expect(master, `${arrow} on the Grand Master`).toHaveAttribute("aria-valuenow", percent);
  }
  for (const [percent, lit] of [["50", { ...AT_REST, "1/27": 128 }], ["100", outputWith(27)]] as const) {
    await page.keyboard.type(percent);
    const number = page.getByRole("textbox", { name: "Type a number", exact: true });
    await expectFrame(number, "after a digit on the Grand Master");
    await expect(number).toHaveValue(percent);
    await key("Enter");
    await expect(number).toHaveCount(0);
    await expect(master).toHaveAttribute("aria-valuenow", percent);
    await expectFrame(master, "after Enter on the number");
    await expectOutput(lit, `the Grand Master at ${percent}`);
  }
  await key("Tab");
  await expectFrameIn(page.locator(".f-top"), "after Tab from the dock");
  await key("Tab");
  await expectFrame(profile, "after Tab from the line at the top: the selected type");
  await key("Tab");
  await expectAtFixture(strobe, "after Tab from the library");
  await key("Shift+Tab");
  await expectFrame(profile, "after Shift and Tab from the DMX map");
  await key("Shift+Tab");
  await expectFrameIn(page.locator(".f-top"), "after Shift and Tab from the library");
  await key("Shift+Tab");
  await expectFrameIn(dock, "after Shift and Tab from the line at the top");

  // 9. Another client stores a layout of 12 x 8 cells with the library at the right. Its key is Command with its place in the row of the layouts, and Tab goes through its widgets as they stand there.
  const data = JSON.stringify({ layout: 1, columns: 12, rows: 8, widgets: [{ key: 1, widget: "library", at: [8, 0, 4, 8] }, { key: 2, widget: "map", at: [0, 0, 8, 8] }] });
  expect(await request(ENGINE, { PutScreen: { screen: null, name: "Map left", data } })).toHaveProperty("Screen");
  await expect(widgetOf(page, "Screens").getByRole("button", { name: "Map left", exact: true })).toBeVisible();
  // Command 1 to 9 open the first 9 screens, and this one is the 10th.
  await widgetOf(page, "Screens").getByRole("button", { name: "Map left", exact: true }).click();
  await expect(page.getByRole("group", { name: "Screen Map left", exact: true })).toBeVisible();
  await key("Meta+k");
  await expectFrame(search, "after Command K in the other layout");
  await key("Tab");
  await expectFrameIn(dock, "after Tab from the library at the right");
  await key("Tab");
  await key("Tab");
  await expectAtFixture(strobe, "after 2 Tabs from the dock to the map at the left");
  await key("ArrowUp");
  await expectAtFixture(mover, "after an arrow up in the other layout");
  await key("Tab");
  await expectFrameIn(library, "after Tab from the map at the left");

  // 10. Command K opens a collapsed library, in the layout Patch.
  await key("Meta+3");
  await library.getByRole("button", { name: "Collapse Fixture library", exact: true }).click();
  await expect(library).toHaveCount(0);
  await key("Meta+k");
  await expectFrame(search, "after Command K with a collapsed library");
  await expectOutput(outputWith(27), "at the end");
});

// Fixture details, at the right of the DMX map in the layout Patch: `details` in the text of the screen, at [20, 0, 4, 16] of 24 x 16, least 2 x 3 cells of 12 x 8. What the window must have:
// - region "Fixture details". With nothing selected it has the size of the rig, "9 fixtures", "1365 channels" and "5 universes in use", and the table "Groups": a row for each group with a button for its name, which opens it with 1 press,
//   the button "Select 2", or "no fixtures" (off), and the button "Remove Front". Without a group: "No groups yet". Under it is the button "+ New group";
// - with 1 selected fixture: its name as a heading, the text fields "Name" and "Address", the maker with the type, "Cameo Thunderwash 600 UV", the radio group "Mode" of the test above, the group "Groups" and the channels of the mode with their names from the fixture file, "1 Dimmer".
//   With more than 1: "2 selected", and the fields "Names" and "First address". The mode is there when all of them have 1 type;
// - Enter gives the text of a field to the engine. On a wrong text he stays in the field, the text stays, the field has `aria-invalid`, and the reason is in the widget. When he leaves the field with a wrong text, the old text comes back,
//   and the line of actions says the reason. The words for a text that is no address are those of the field New address;
// - the group "Groups" has a button for each group, with `aria-pressed` true, false or mixed: "Front", and "Front 1 of 2" when only some of the fixtures are in it. A press puts all in, and a press on a pressed one takes all out.
//   "+ New group" makes a group of the selected fixtures and opens its name: the text field "Name of the group";
// - the key W and the action "Rename" on the line go to the field "Name", also Enter on a fixture in the DMX map. A digit goes to the field "Address" while fixtures are selected and nothing waits;
// - region "DMX map" has the radio group "View" with "Map" and "List", and the search box "Filter the rig". The filter finds a part of a name, a type, a group and an address. The heading then says "6 of 9 fixtures", and Escape empties the filter;
// - the list is the table "Fixtures" with the columns COLUMNS. A press on a title sorts the rows, and a second one turns the order: the title has `aria-sort`. A row has `aria-selected`: Shift, Command and Command A work as on the map.
//   A double press on a name or on an address opens it: the text field "Name" or "Address" in its cell. Tab goes to the next field of the row, with what he typed stored, and Escape gives the old text back.
//   The mode is the list "Mode of UV wash" of the kit (`Picker`) when the type has more than 1, and Output is the name of the output, or "no output". No column is out of the widget, also with a long name.
test.describe(() => {
  // The garage rig with all fixture files: the few files of the other tests do not have its types, so no fixture could get another mode.
  test.use({ library: async ({}, use) => use("fixtures/qlcplus") });

  test("Fixture details and the list: a new name, a typed address, another mode and a group of 2 fixtures, each at its place on the screen. The DMX values follow, a wrong address says why, and a long name moves no column out of the widget", async ({ page, engine: ENGINE, network }) => {
    const device = await network.plug("Strip");
    expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: device.address, color: "Rgbw" } }, universes: [1], rate: null } })).toBe("Accepted");
    const fullAt = async (fixture: number) => expect(await send(ENGINE, { SetIntensity: { target: { Fixture: { fixture } }, intensity: FULL } })).toHaveProperty("Grabbed");
    const expectOutput = (lit: Lit, why: string) => afterEngine(() => litAt(ENGINE, OUTPUT, [1]), why).toEqual({ first: 1, full: true, lit });
    const commandsFor = async (act: () => Promise<void>) =>
      (await sentBy(page, async () => {
        await act();
        await settled(page);
      })).map(nameOf);
    const details = detailsOf(page);
    const { map, table, filter, rows, rowOf, show, press, open, titleOf, expectNames } = listOf(page);
    const { modeOf } = libraryOf(page);
    const pressSpot = pressSpotOf(page);
    const key = (name: string) => page.keyboard.press(name);
    const pressUndo = () => widgetOf(page, "Undo and Redo").getByRole("button", { name: "Undo", exact: true }).click();
    /** The fixtures of each group in the engine, by the names of the groups. */
    const expectGroups = (groups: Record<string, number[]>, why: string) =>
      afterEngine(async () => Object.fromEntries((await query(ENGINE)).groups.map(({ name, members }) => [name, members.map((member) => ("Fixture" in member ? member.Fixture.fixture : member)).sort()])), why).toEqual(groups);

    const [MOVER, STROBE] = [1, 5];
    await fullAt(UV_WASH);
    await openDesk(page, ENGINE);
    await recordCommands(page);
    await expectOutput(outputWith(27), "at the start");

    // 1. Nothing is selected: the size of the rig, by hand from the show file. 23 + 2 + 4 + 49 + 7 channels in universe 1, and 4 strips with 80 pixels of 4 channels, each in a universe of its own.
    for (const text of ["9 fixtures", "1365 channels", "5 universes in use", "No groups yet"]) await expect(details).toContainText(text);

    // 2. The UV wash: what it is, and a new name. No value changes.
    await pressSpot(27);
    await expect(details.getByRole("heading", { name: "UV wash", exact: true })).toBeVisible();
    await expect(fieldOf(page, "Name")).toHaveValue("UV wash");
    await expect(fieldOf(page, "Address")).toHaveValue("1/27");
    for (const text of ["Cameo Thunderwash 600 UV", "1 Dimmer", "2 Strobe"]) await expect(details).toContainText(text);
    for (const [mode, on] of [["1 Channel 1 (1)", false], ["1 Channel 2 (1)", false], ["2 Channel (2)", false], ["4 Channel (4)", true]] as const) await expect(modeOf(mode), mode).toBeChecked({ checked: on });
    await fieldOf(page, "Name").fill("Back wash");
    await key("Enter");
    await expect(blockOf(page, "Back wash", 27, 4)).toHaveAttribute("aria-selected", "true");
    await expect(lineOf(page)).toContainText("Back wash");
    await expect(details.getByRole("heading", { name: "Back wash", exact: true })).toBeVisible();
    await expectOutput(outputWith(27), "a new name");
    await pressUndo();
    await expect(fieldOf(page, "Name")).toHaveValue("UV wash");
    await key("w");
    await expect(fieldOf(page, "Name")).toBeFocused();
    await page.keyboard.type("Back wash");
    await key("Enter");
    await expect(blockOf(page, "Back wash", 27, 4)).toHaveCount(1);

    // 3. The address. The first digit goes to its field, because the fixture is selected and no field has the keyboard.
    await pressSpot(27);
    await page.keyboard.type("1/300");
    await expect(fieldOf(page, "Address")).toHaveValue("1/300");
    await expectOutput(outputWith(27), "before Enter");
    await key("Enter");
    await expect(blockOf(page, "Back wash", 300, 4)).toHaveAttribute("aria-selected", "true");
    await expectOutput(outputWith(300), "a typed address");

    // Used channels, and a text that is no address: he stays in the field with the reason, and no value changes. When he leaves it, the address of now comes back.
    const NO_ADDRESS = "Address: 1 to 512 · Example: 1/100";
    for (const [text, why] of [["1/83", "Channels: used by Strobe"], ["3/600", NO_ADDRESS]] as const) {
      await fieldOf(page, "Address").fill(text);
      await key("Enter");
      await expect(details, text).toContainText(why);
      await expect(fieldOf(page, "Address"), text).toHaveAttribute("aria-invalid", "true");
      await expect(fieldOf(page, "Address"), text).toBeFocused();
      await expect(fieldOf(page, "Address"), text).toHaveValue(text);
      await expectOutput(outputWith(300), text);
    }
    await fieldOf(page, "Name").click();
    await expect(fieldOf(page, "Address")).toHaveValue("1/300");
    await expect(details).not.toContainText(NO_ADDRESS);
    await expect(lineOf(page)).toContainText(NO_ADDRESS);

    // 4. Another mode of the Mover. In the mode with 16 channels its dimmers are the channels 3 and 11, and it has no Color macro. It keeps its values. Its white is the channel 19, then the channel 16.
    await fullAt(MOVER);
    await expectOutput({ ...outputWith(300), "1/6": 255, "1/14": 255, "1/19": 255 }, "the Mover at full with 23 channels");
    await pressSpot(1);
    await expect(modeOf("23 Channel (23)")).toBeChecked();
    await modeOf("16 Channel (16)").click();
    await expect(blockOf(page, "Mover", 1, 16)).toHaveAttribute("aria-selected", "true");
    await expect(modeOf("16 Channel (16)")).toBeChecked();
    await expect(details).toContainText("11 Wash: Dimmer");
    await expectOutput({ ...MODE_16, "1/3": 255, "1/11": 255, "1/16": 255, "1/300": 255 }, "the Mover at full with 16 channels");

    // 5. The list. The Mover stays selected.
    await show("List");
    await expect(map.getByRole("option")).toHaveCount(0);
    await expect(table.getByRole("columnheader")).toHaveText(COLUMNS);
    await expect(rows).toHaveCount(9);
    await expect(rowOf("Mover")).toHaveAttribute("aria-selected", "true");
    const output = `DDP to ${device.address}`;
    await expect(rowOf("Back wash").getByRole("cell")).toHaveText(["3", "Back wash", /^1\/300/, "Thunderwash 600 UV", /4 Channel$/, "4", "", output]);
    await expect(rowOf("Haze").getByRole("cell")).toHaveText(["2", "Haze", "1/25", "Hz-200 DMX", "Default", "2", "", output]);
    await expect(rowOf("LED Matrix line 4").getByRole("cell")).toHaveText(["9", "LED Matrix line 4", "5/1", "RGBW strip", "80 pixels", "320", "", "no output"]);

    // By address at first, then by name, and by name from the end. The Back wash is now after the Strobe.
    const matrix = [1, 2, 3, 4].map((line) => `LED Matrix line ${line}`);
    await expect(titleOf("Address")).toHaveAttribute("aria-sort", "ascending");
    await expectNames(["Mover", "Haze", "Ball", "Strobe", "Back wash", ...matrix], "by address");
    const byName = ["Back wash", "Ball", "Haze", ...matrix, "Mover", "Strobe"];
    for (const [order, expected] of [["ascending", byName], ["descending", [...byName].reverse()]] as const) {
      await titleOf("Name").getByRole("button").click();
      await expect(titleOf("Name")).toHaveAttribute("aria-sort", order);
      await expectNames(expected, `by name, ${order}`);
    }
    await expect(titleOf("Address")).not.toHaveAttribute("aria-sort", /ascending|descending/);
    await press("Strobe");
    await press("LED Matrix line 4", ["Shift"]);
    for (const name of ["Strobe", "Mover", "LED Matrix line 4"]) await expect(rowOf(name), "a press and a press with Shift").toHaveAttribute("aria-selected", "true");
    await expect(details).toContainText("3 selected");

    // The filter: "led" is in the type of the Ball and of the Strobe, and in the name of each strip.
    for (const [text, reading, found] of [["led", "6 of 9 fixtures", ["Strobe", ...[...matrix].reverse(), "Ball"]], ["3/1", "1 of 9 fixtures", ["LED Matrix line 2"]]] as const) {
      await filter.fill(text);
      await expect(map).toContainText(reading);
      await expectNames([...found], text);
    }
    await key("Escape");
    await expect(filter).toHaveValue("");
    await expect(rows).toHaveCount(9);

    // 6. The name and the address in the list. Tab stores the name and opens the address. A wrong address keeps the field, and Escape gives the old one back.
    const nameField = await open("Back wash", "Name");
    await expect(nameField).toBeFocused();
    await expect(nameField).toHaveValue("Back wash");
    await page.keyboard.type("Rear wash");
    await key("Tab");
    const addressField = table.getByRole("textbox", { name: "Address", exact: true });
    await expect(addressField).toBeFocused();
    await expect(addressField).toHaveValue("1/300");
    await page.keyboard.type("1/250");
    await key("Enter");
    await expect(rowOf("Rear wash").getByRole("cell").nth(COLUMNS.indexOf("Address"))).toHaveText(/^1\/250/);
    await expectOutput({ ...MODE_16, "1/3": 255, "1/11": 255, "1/16": 255, "1/250": 255 }, "an address in the list");
    await open("Rear wash", "Address");
    await page.keyboard.type("1/83");
    await key("Enter");
    await expect(table).toContainText("Channels: used by Strobe");
    await expect(addressField).toBeFocused();
    await key("Escape");
    await expect(addressField).toHaveCount(0);
    await expect(rowOf("Rear wash").getByRole("cell").nth(COLUMNS.indexOf("Address"))).toHaveText(/^1\/250/);
    await expectOutput({ ...MODE_16, "1/3": 255, "1/11": 255, "1/16": 255, "1/250": 255 }, "a wrong address in the list");

    // 7. A group of 2 fixtures. The filter finds the group. Then the Mover joins it, and the press after it takes both selected fixtures out.
    await press("Rear wash");
    await press("Strobe", ["Meta"]);
    await expect(table.getByRole("row", { selected: true })).toHaveCount(2);
    await expect(details).toContainText("2 selected");
    await groupIn(page, "+ New group").click();
    const groupName = details.getByRole("textbox", { name: "Name of the group", exact: true });
    await expect(groupName).toBeFocused();
    await page.keyboard.type("Front");
    await key("Enter");
    await expect(groupIn(page, "Front")).toHaveAttribute("aria-pressed", "true");
    await expectGroups({ Front: [UV_WASH, STROBE] }, "the new group");
    await expect(rowOf("Strobe").getByRole("cell").nth(COLUMNS.indexOf("Groups"))).toHaveText("Front");
    await filter.fill("front");
    await expectNames(["Strobe", "Rear wash"], "the filter with the name of a group");
    await filter.fill("");
    await press("Mover");
    await expect(groupIn(page, "Front")).toHaveAttribute("aria-pressed", "false");
    await press("Strobe", ["Meta"]);
    await expect(groupIn(page, "Front 1 of 2")).toHaveAttribute("aria-pressed", "mixed");
    await groupIn(page, "Front 1 of 2").click();
    await expect(groupIn(page, "Front")).toHaveAttribute("aria-pressed", "true");
    await expectGroups({ Front: [MOVER, UV_WASH, STROBE] }, "the Mover joins the group");
    await groupIn(page, "Front").click();
    await expectGroups({ Front: [UV_WASH] }, "the Mover and the Strobe are out of the group");

    // 8. A long name of a fixture and of a group, in the 3 window sizes: each column and each button is in its widget.
    const LONG = "Rear wash at the left end of the truss over the drum riser";
    await press("Rear wash");
    await fieldOf(page, "Name").fill(LONG);
    await key("Enter");
    await expect(rowOf(LONG)).toHaveCount(1);
    // Escape in the field ends it, and Escape with no field and nothing that waits selects nothing.
    await key("Escape");
    await key("Escape");
    const groups = details.getByRole("table", { name: "Groups", exact: true });
    await groups.getByRole("button", { name: "Front", exact: true }).click();
    await expect(groupName).toHaveValue("Front");
    await page.keyboard.type(LONG);
    await key("Enter");
    await expectGroups({ [LONG]: [UV_WASH] }, "a long name of a group");
    for (const size of WINDOWS) {
      await page.setViewportSize(size);
      await fitted(page);
      const titles = await table.getByRole("columnheader").allInnerTexts();
      const hidden = COLUMNS.filter((column) => !titles.some((title) => title.trim() === column));
      expect(["", "Output", "Ch,Output"], `the hidden columns at ${size.width}`).toContain(hidden.join());
      await expectBeside(table.getByRole("columnheader"), map, `the columns at ${size.width}`);
      await expectBeside(rowOf(LONG).getByRole("cell"), map, `the row with the long name at ${size.width}`);
      expect((await rowOf(LONG).boundingBox())!.height, `the row with the long names has 1 height at ${size.width}`).toBe((await rowOf("Mover").boundingBox())!.height);
      await expectBeside(groups.getByRole("button"), details, `the groups at ${size.width}`);
      await expect(groups.getByRole("button", { name: `Remove ${LONG}`, exact: true })).toBeInViewport({ ratio: 1 });
      await page.screenshot({ path: `harness/out/b4/desk/details-${size.width}.png` });
    }
    await page.setViewportSize(WINDOWS[0]!);
    await groups.getByRole("button", { name: "Select 1", exact: true }).click();
    await expect(table.getByRole("row", { selected: true })).toHaveCount(1);
    await expect(rowOf(LONG)).toHaveAttribute("aria-selected", "true");
    await key("Escape");
    await groups.getByRole("button", { name: `Remove ${LONG}`, exact: true }).click();
    await expect(details).toContainText("No groups yet");
    await expectGroups({}, "Remove of the group");
    await pressUndo();
    await expectGroups({ [LONG]: [UV_WASH] }, "Undo of Remove");

    // 9. The map again: the selected fixture is there. Enter on it opens its name.
    await press(LONG);
    await show("Map");
    await expect(table).toHaveCount(0);
    const block = blockOf(page, LONG, 250, 4);
    await expect(block).toHaveAttribute("aria-selected", "true");
    await key("Meta+k");
    await key("Tab");
    await expectFrame(block, "after Tab from the library");
    expect(await commandsFor(() => key("Enter")), "Enter on a fixture changes nothing").toEqual([]);
    await expect(fieldOf(page, "Name")).toBeFocused();
    await expect(fieldOf(page, "Name")).toHaveValue(LONG);
    await expectOutput({ ...MODE_16, "1/3": 255, "1/11": 255, "1/16": 255, "1/250": 255 }, "at the end");

    // 10. The names and addresses of 3 fixtures in the list with the keys only. Return on the selected row opens its name. Tab goes from cell to cell and on to the next row, Shift Tab goes back, and Return goes to the same cell of the next row. Escape gives the old text back.
    const expectCell = async (label: "Number" | "Name" | "Address", value: string) => {
      const cell = table.getByRole("textbox", { name: label, exact: true });
      await expect(cell, `the field ${label} with ${value}`).toBeFocused();
      await expect(cell, `the field ${label}`).toHaveValue(value);
    };
    const type = async (text: string, then: string) => {
      await page.keyboard.type(text);
      await key(then);
    };
    // The key V on the line of actions opens the list and goes back to the map. With nothing selected the first fixture gets the frame, else the selected one, and Enter opens its name.
    await key("Escape");
    await key("Escape");
    await expect(actionOf(page, "List")).toContainText("V");
    await key("v");
    await expectFrame(rowOf("Mover"), "V opens the list at the first fixture");
    await key("Enter");
    await expectCell("Name", "Mover");
    await key("Escape");
    await key("v");
    await expect(table).toHaveCount(0);
    await expect(blockOf(page, "Mover", 1, 16), "the map keeps the selection").toHaveAttribute("aria-selected", "true");
    await key("v");
    await expectFrame(rowOf("Mover"), "V opens the list at the selected fixture");
    await press("LED Matrix line 1");
    await key("Enter");
    await expectCell("Name", "LED Matrix line 1");
    await type("Strip A", "Tab");
    await expectCell("Address", "2/1");
    await type("2/11", "Tab");
    await expectCell("Number", "7");
    await key("Tab");
    await expectCell("Name", "LED Matrix line 2");
    await type("Strip B", "Tab");
    await expectCell("Address", "3/1");
    await type("3/11", "Enter");
    await expectCell("Address", "4/1");
    await type("4/11", "Shift+Tab");
    await expectCell("Name", "LED Matrix line 3");
    await type("Strip C", "Enter");
    await expectCell("Name", "LED Matrix line 4");
    await type("no name", "Escape");
    await expect(table.getByRole("textbox")).toHaveCount(0);
    await expectFrame(rowOf("LED Matrix line 4"), "Escape gives the row the keyboard");
    // In the last cell of the last row, Tab takes the value and goes on to Fixture details, after the table. In the first cell, Shift Tab goes to the filter, before the table.
    await key("Enter");
    await key("Tab");
    await type("5/11", "Tab");
    await expect(table.getByRole("textbox")).toHaveCount(0);
    await expect(details.locator(":focus"), "the frame is in Fixture details").toHaveCount(1);
    await expect(rowOf("LED Matrix line 4").getByRole("cell").nth(COLUMNS.indexOf("Address"))).toHaveText(/^5\/11/);
    await press("Mover");
    await key("Enter");
    await key("Shift+Tab");
    await expect(table.getByRole("textbox", { name: "Number", exact: true })).toBeFocused();
    await key("Shift+Tab");
    await expect(filter).toBeFocused();
    await expect(table.getByRole("textbox")).toHaveCount(0);
    await afterEngine(async () => (await query(ENGINE)).patch.filter(({ name }) => name.startsWith("Strip ")).map(({ name, universe, address }) => `${name}, ${universe}/${address}`).sort(), "3 names and 3 addresses").toEqual(["Strip A, 2/11", "Strip B, 3/11", "Strip C, 4/11"]);
  });
});

// What the desk says after a change of the patch. More that the window must have:
// - Command Shift Z is not Undo;
// - the state of the rig says "No output in use" with a grey lamp while no universe has an output. After that, a universe with fixtures and no output is a warning;
// - Remove says how many cue stacks had a value for the fixtures. A new mode says how many fixtures have a new address;
// - an address can have a slash or a point, and zeros at the start: 1/7, 1.007 and 01/007 are the same. In the address of a fixture of the show, a channel alone is in the universe of this fixture;
// - a name and a mode in the list go to all selected fixtures when the row is one of them;
// - the import shows Fixture details when he must do something there. A fixture whose group the engine refused is in the show, and its own row gives the reason. Fixtures of 1 type with no name get numbers.
test.describe(() => {
  test.use({ show: async ({}, use, testInfo) => use(testInfo.outputPath("new.bossylights")), library: async ({}, use) => use("fixtures/qlcplus") });

  test("the desk says what else changed: an import into other layouts, addresses in other forms, a new mode and a new name for the selected rows, and a removed fixture that a cue uses", async ({ page, engine: ENGINE, network, clock }) => {
    const details = detailsOf(page);
    const { open, press, rowOf, show } = listOf(page);
    const key = (name: string) => page.keyboard.press(name);
    const line = lineOf(page);
    const expectRig = (rig: string[], why: string) =>
      afterEngine(async () => (await query(ENGINE)).patch.map(({ name, universe, address, channels }) => `${name}, ${universe}/${address}, ${channels}`), why).toEqual(rig);
    const importTable = async (lines: string[]) => {
      await page.getByRole("button", { name: "File", exact: true }).click();
      const chooser = page.waitForEvent("filechooser");
      await page.getByRole("dialog", { name: "File", exact: true }).getByRole("button", { name: "Import a patch from a CSV file…", exact: true }).click();
      await (await chooser).setFiles({ name: "Club.csv", mimeType: "text/csv", buffer: Buffer.from(lines.join("\n")) });
    };
    const importing = details.getByRole("heading", { name: "Import a patch", exact: true });

    await test.step("the import opens Fixture details", async () => {
      await openDesk(page, ENGINE);
      await details.getByRole("button", { name: "Collapse Fixture details", exact: true }).click();
      await expect(details).toHaveCount(0);
      await importTable(["Lampe,Kanal,Modell", "A,1/1,Analogue Dimmer 6Ch"]);
      await expect(importing).toBeVisible();
      await details.getByRole("button", { name: "Close", exact: true }).click();
      await showLayout(page, "Stage");
      await importTable(["Name,Address,Type", "A,1/600,Analogue Dimmer 6Ch"]);
      await expect(importing, "in a layout without Fixture details").toBeVisible();
      await expect(details).toContainText("Address: 1/600 not valid");
      await details.getByRole("button", { name: "Close", exact: true }).click();
    });

    await test.step("addresses in other forms, and a group that the engine refuses", async () => {
      await importTable(["Name,Address,Type,Mode,Groups", "P 1,1.001,Analogue Dimmer 6Ch,1Ch Group Mode,", `P 2,01/002,Analogue Dimmer 6Ch,1Ch Group Mode,${"x".repeat(140)}`, "P 3,003,Analogue Dimmer 6Ch,1Ch Group Mode,", "P 4,1/20,Analogue Dimmer 6Ch,1Ch Group Mode,"]);
      await expect(line).toContainText("Imported: 4 of 4 · Not in group: P 2 · ");
      await expectRig(["P 1, 1/1, 1", "P 2, 1/2, 1", "P 3, 1/3, 1", "P 4, 1/20, 1"], "the import");
      await expect(importing).toHaveCount(0);
      await importTable(["Address,Type,Mode", "2/1,Analogue Dimmer 6Ch,1Ch Group Mode", "2/2,Analogue Dimmer 6Ch,1Ch Group Mode"]);
      await expect(line).toContainText("Imported: 2 of 2");
      await expectRig(["P 1, 1/1, 1", "P 2, 1/2, 1", "P 3, 1/3, 1", "P 4, 1/20, 1", "Analogue Dimmer 6Ch 1, 2/1, 1", "Analogue Dimmer 6Ch 2, 2/2, 1"], "fixtures with no name");
      expect((await query(ENGINE)).groups.map(({ name }) => name), "a table with no names makes no group").toEqual([]);
      await key("Backspace");
      await expect(rowOf("P 1")).toHaveCount(0);
      await expectRig(["P 1, 1/1, 1", "P 2, 1/2, 1", "P 3, 1/3, 1", "P 4, 1/20, 1"], "the fixtures with no name are removed");
    });

    await test.step("the state of the rig", async () => {
      const lamp = widgetOf(page, "State of the rig");
      await expect(lamp).toContainText("No output in use");
      await expect(lamp.locator("[data-colour]")).toHaveAttribute("data-colour", "plain");
      const device = await network.plug("Strip");
      const setUniverses = (universes: number[]) => send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: device.address, color: "Rgbw" } }, universes, rate: null } });
      expect(await setUniverses([8])).toBe("Accepted");
      // The device answers in the next second of the engine.
      await clock.advance(1000);
      await expect(lamp, "an output for a universe with no fixture").toContainText("Universe 1: no output");
      await expect(lamp.locator("[data-colour]")).toHaveAttribute("data-colour", "warn");
      expect(await setUniverses([1])).toBe("Accepted");
      await clock.advance(1000);
      await expect(lamp).toContainText("OK");
    });

    await test.step("a typed address", async () => {
      await show("List");
      await press("P 4");
      for (const [typed, at] of [["100", "1/100"], ["2.030", "2/30"], ["31", "2/31"]] as const) {
        await fieldOf(page, "Address").fill(typed);
        await key("Enter");
        await expectRig(["P 1, 1/1, 1", "P 2, 1/2, 1", "P 3, 1/3, 1", `P 4, ${at}, 1`], typed);
      }
      const address = await open("P 4", "Address");
      await address.fill("020");
      await key("Enter");
      await expectRig(["P 1, 1/1, 1", "P 2, 1/2, 1", "P 3, 1/3, 1", "P 4, 2/20, 1"], "in the list");
    });

    await test.step("a new name and a new mode for all selected rows", async () => {
      await press("P 1");
      await press("P 4", ["Shift"]);
      await expect(line).toContainText("P 1 to 4");
      const name = await open("P 2", "Name");
      await expect(line).toContainText("P 1 to 4");
      await name.fill("Wash");
      await key("Enter");
      await expectRig(["Wash 1, 1/1, 1", "Wash 2, 1/2, 1", "Wash 3, 1/3, 1", "Wash 4, 2/20, 1"], "a new name");
      const before = (await query(ENGINE)).patch;
      await rowOf("Wash 2").getByRole("combobox", { name: /^Mode of Wash 2/ }).click();
      await page.getByRole("option", { name: "6Ch Mode", exact: true }).click();
      await afterEngine(async () => (await query(ENGINE)).patch.map(({ channels }) => channels), "the mode of all 4").toEqual([6, 6, 6, 6]);
      const moved = (await query(ENGINE)).patch.filter(({ universe, address }, at) => universe !== before[at]!.universe || address !== before[at]!.address).length;
      expect(moved, "some fixtures moved").toBeGreaterThan(0);
      await expect(line).toContainText(`New address: ${moved} ${moved === 1 ? "fixture" : "fixtures"}`);
      await press("Wash 4");
      await expect(line).not.toContainText("New address");
    });

    await test.step("Remove says which cue stacks used the fixture, and Command Shift Z does the step again", async () => {
      expect(await send(ENGINE, { SetIntensity: { target: { Fixture: { fixture: 4 } }, intensity: FULL } })).toHaveProperty("Grabbed");
      expect(await send(ENGINE, "Record")).not.toHaveProperty("Refused");
      const count = async () => (await query(ENGINE)).patch.length;
      await press("Wash 4");
      await expect(actionOf(page, "Remove"), "what uses it shows before the press").toContainText("Used by: 1 cue stack");
      await key("Backspace");
      await afterEngine(count, "Remove").toBe(3);
      await expect(line).toContainText("Removed: Wash 4 · Used by: 1 cue stack");
      await press("Wash 1");
      await expect(actionOf(page, "Remove")).not.toContainText("Used by");
      await key("Backspace");
      await afterEngine(count, "Remove of a fixture that no cue uses").toBe(2);
      await expect(line).not.toContainText("is removed");
      await key("Meta+z");
      await afterEngine(count, "Command Z").toBe(3);
      await key("Meta+Shift+z");
      await afterEngine(count, "Command Shift Z").toBe(2);
    });
  });
});
