import type { Locator, Page } from "@playwright/test";
import { query, request, send } from "../api";
import { nameOf, recordCommands, sentBy } from "../commands";
import { type Lit, litAt } from "../delta";
import { actionOf, drag, expectFrame, expectFrameIn, expectNoFrame, expectWhole, lineOf, middleOf, openDesk, spotOf, widgetOf, WINDOWS } from "../desk";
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

/** The widgets that the operator sees: the fixture library and the DMX map in the layout Patch, and the dock. */
const WIDGETS = ["Fixture library", "DMX map", "Actions", "Blackout", "Undo and Redo", "State of the rig", "Release", "Grand Master"];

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

/** The controls of the fixture library, and those that the line of actions has for a new fixture. */
function libraryOf(page: Page) {
  const library = widgetOf(page, "Fixture library");
  return {
    library,
    search: library.getByRole("searchbox", { name: "Search the library", exact: true }),
    types: library.getByRole("option"),
    typeOf: (maker: string, model: string) => library.getByRole("option", { name: `${maker} ${model}`, exact: true }),
    quantity: lineOf(page).getByRole("textbox", { name: "Quantity", exact: true }),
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
    await expect(lineOf(page)).toContainText(`${count} fixtures`);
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
});

// The fixture library, at the left of the DMX map in the layout Patch: `library` in the text of the screen, at [0, 0, 4, 16] of 24 x 16, least 2 x 3 cells of 12 x 8. What the window must have:
// - region "Fixture library" with the search box "Search the library", which searches with each letter. Below it is the list box "Fixture types": an option for each result, in the order of the engine and at most 50,
//   with the maker and the name as its name, "Proel Analogue Dimmer 6Ch". The selected type has `aria-selected`;
// - the radio group "Mode" in the library, while a type is selected: a radio button for each mode with its channels, "6Ch Mode (6)" and "1Ch Group Mode (1)". The mode that the engine proposes is on at first: here the first one.
//   The choice stays until he selects another type. (In the mockup it is in Fixture details, which comes later.);
// - before Move, the region "Actions" has the text field "Quantity" and the buttons "Add" (key Enter, from Quantity) and "Place" (key P, `aria-pressed` while it waits for a press on the map).
//   With no selected type both are off: "Add: Select a type in the library". After Add the quantity is 1 again;
// - a drag of a type and Place show the ghost: the note "Analogue Dimmer 6Ch". It stands at the first free place from the pointer on (`NextPlace` with the quantity 0), and the drop goes there;
// - a double press on a type and Enter put it at the free channel that he pressed last on the map, else at the first free place of the show. The first Enter in the search takes the first result and goes to Quantity.
//   Enter in Quantity adds, and the keys stay in Quantity. A quick second Enter waits for the first one: 3 times Enter are 3 fixtures at 3 places;
// - the new fixtures are selected. 1 gesture is 1 step of Undo;
// - with no place for the type, the line of actions says NO_PLACE, and the page sends no command. Place waits on.
test.describe(() => {
  // An empty show, and all fixture files: no search in the few files of the other tests has more than 50 results.
  test.use({ show: async ({}, use, testInfo) => use(testInfo.outputPath("new.bossylights")), library: async ({}, use) => use("fixtures/qlcplus") });

  const NO_PLACE = "There is no free place";
  /** The most results of a search (`MATCHES` in crates/wire/src/lib.rs). */
  const MOST_TYPES = 50;

  test("a new fixture from the library in 5 ways, each at its address: a drag, Place and a press, a double press, Enter, and a free place first. Used channels give the next free place, 3 times Enter adds 3, 1 Undo takes back 4, and a full rig says so", async ({ page, engine: ENGINE, network }) => {
    const device = await network.plug("Strip");
    expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: device.address, color: "Rgbw" } }, universes: [1], rate: null } })).toBe("Accepted");
    const expectOutput = (lit: Lit, why: string) => afterEngine(() => litAt(ENGINE, OUTPUT, [1]), why).toEqual({ first: 1, full: true, lit });
    const { search, types, typeOf, quantity, library } = libraryOf(page);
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
      await expect(lineOf(page)).toContainText(`${name}: Select a type in the library`);
    }

    // 1. The search. More than 50 types have a word that starts with "led", and the list shows 50 of them. Another text shows its own results.
    await search.click();
    await page.keyboard.type("led");
    await expect(types).toHaveCount(MOST_TYPES);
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
    const modeOf = (name: string) => library.getByRole("radiogroup", { name: "Mode", exact: true }).getByRole("radio", { name, exact: true });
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
    for (const { way, address, put } of ways) {
      await put();
      const block = blockOf(page, DIMMER, address, 1);
      await expect(block, way).toHaveAttribute("aria-selected", "true");
      await expectCovers(page, block, address, way, 1);
      await expect(ghostOf(page, DIMMER), way).toHaveCount(0);
      addresses.push(address);
      await expectPatched(addresses, way);
      await expectLightAt([address], way);
      await releaseAll();
    }
    // `first` is the number of its first light, and `runs` has its channels: both come from the number and the address.
    const records = (await patch()).map(({ fixture: _, address: _at, first: _first, runs: _runs, ...record }) => record);
    expect(records[0]).toMatchObject({ name: DIMMER, maker: "Proel", model: DIMMER, mode: "1Ch Group Mode", universe: 1, channels: 1 });
    for (const record of records) expect(record, "each way gives the same record").toEqual(records[0]);

    // 3. 1/1 and 1/2 are used: the ghost stands at 1/3, and the drop goes there.
    await dragTo(1, () => expectGhost(3));
    await expect(blockOf(page, DIMMER, 3, 1)).toHaveAttribute("aria-selected", "true");
    await expectPatched([...addresses, 3], "a drop on used channels");
    await expectLightAt([3], "a drop on used channels");
    await releaseAll();

    // 4. 3 times Enter in Quantity adds 3 fixtures. The last 2 come at once: the second of them comes before the engine gave the place of the first one.
    await search.click();
    await page.keyboard.press("Enter");
    await expectFrame(quantity, "after Enter in the search");
    await page.keyboard.press("Enter");
    await expect(blockOf(page, DIMMER, 4, 1)).toHaveAttribute("aria-selected", "true");
    await expectFrame(quantity, "after Enter in Quantity");
    await quantity.evaluate((field) => {
      for (let enter = 0; enter < 2; enter++) for (const type of ["keydown", "keyup"]) field.dispatchEvent(new KeyboardEvent(type, { key: "Enter", code: "Enter", bubbles: true, cancelable: true }));
    });
    const seven = [...addresses, 3, 4, 5, 6];
    await expect(blockOf(page, DIMMER, 6, 1)).toHaveCount(1);
    await expectPatched(seven, "3 times Enter in Quantity");
    await expectFrame(quantity, "after 3 times Enter");
    await expectLightAt([4, 5, 6], "3 times Enter in Quantity");
    await releaseAll();

    // 5. Quantity 4 and Add: 4 fixtures in a row, all selected. 1 Undo takes all 4 back, with their light.
    await quantity.fill("4");
    await actionOf(page, "Add").click();
    await expect(lineOf(page)).toContainText("4 fixtures");
    await expectPatched([...seven, 7, 8, 9, 10], "Quantity 4");
    await expect(quantity).toHaveValue("1");
    await expectLightAt([7, 8, 9, 10], "Quantity 4");
    await press("Undo and Redo", "Undo");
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
});

// The keys of the new window. Each widget is 1 stop for Tab, from the left to the right, and the dock is the last one. After the dock comes the first widget again, and Shift and Tab goes the other way.
// In a widget the frame starts at the selected thing, else at the one that had it last, else at the first one. The test sees the frame as the keyboard focus with the line of `:focus-visible` (`expectFrame`).
// | The operator presses | The frame is then on, and Enter uses it |
// |---|---|
// | Command K | the search box "Search the library", with its text selected. A collapsed library opens. A letter goes into the text and is no command, but Command B works |
// | an arrow down in the search | the first result, which is then selected. The arrows go through the results |
// | Enter in the search or on a type | the text field "Quantity", with its text selected |
// | Enter in Quantity | Quantity: the new fixture is there, and the next Enter adds 1 more |
// | a digit, not in a field | Quantity, with this digit. On a slider: the text field "Type a number" over it, and Enter gives the number to the slider, which has the frame again |
// | Tab or Shift and Tab to the DMX map | the selected fixture. An arrow goes to the nearest fixture in this direction, and also selects it. With none there, left and right go to the next line. At the first fixture an arrow left changes nothing |
// | M | the fixture, as before. The text field "New address" is in the place of Quantity while Move or Place waits |
// | a digit while Move waits | "New address", with this digit. Enter moves the fixtures, and then the frame is on the fixture again. An address that the engine refuses stays in the field with its text selected, the line says why, and Move waits on |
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

  // 3. Move with a typed address. The Strobe uses 1/83, so this address stays in the field, and the next digit replaces it.
  await key("Shift+Tab");
  await expectAtFixture(dimmerAt(88), "after Shift and Tab");
  await key("m");
  await expect(actionOf(page, "Move")).toHaveAttribute("aria-pressed", "true");
  await expectAtFixture(dimmerAt(88), "after M");
  await page.keyboard.type("1/83");
  await expectFrame(newAddress, "after the first digit");
  await expect(newAddress).toHaveValue("1/83");
  await key("Enter");
  await expect(lineOf(page)).toContainText("Strobe uses these channels");
  await expect(actionOf(page, "Move")).toHaveAttribute("aria-pressed", "true");
  await expectFrame(newAddress, "after Enter on used channels");
  await expectOutput(withDimmer(88), "after Enter on used channels");
  await page.keyboard.type("1/200");
  await expect(newAddress).toHaveValue("1/200");
  expect(await commandsFor(() => key("Enter"))).toEqual(["Move"]);
  await expectAtFixture(dimmerAt(200), "after Enter in New address");
  await expectCovers(page, dimmerAt(200), 200, "the moved fixture", 6);
  await expect(actionOf(page, "Move")).toHaveAttribute("aria-pressed", "false");
  await expect(newAddress).toHaveCount(0);
  await expectOutput(withDimmer(200), "the moved fixture");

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
  await expect(lineOf(page)).toContainText("2 fixtures");
  for (const [number, address] of [[1, 88], [2, 94]] as const) await expect(blockOf(page, `${DIMMER} ${number}`, address, 6)).toHaveAttribute("aria-selected", "true");
  await expect(quantity).toHaveValue("1");
  await key("Shift+Tab");
  await expectFrameIn(map, "after Shift and Tab with 2 selected fixtures");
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

  // 7. He presses Blackout 2 times with the mouse: it has no frame, so Enter does not press it again.
  const blackout = widgetOf(page, "Blackout").getByRole("button", { name: "Blackout", exact: true });
  for (const on of ["true", "false"]) {
    await blackout.click();
    await expect(blackout).toHaveAttribute("aria-pressed", on);
  }
  await expectNoFrame(page, "after a press on Blackout with the mouse");
  expect(await commandsFor(() => key("Enter")), "Enter after a press with the mouse").toEqual([]);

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

  // 8. Tab: the DMX map, the dock, the fixture library, and back. In the dock he goes to Blackout and to the Grand Master. 50 % of 255 is 128, as the level is round(50 × 255 / 100) = 128.
  /** Presses `arrow` until `control` has the frame. Each press goes to the next control of the line, so it ends after the controls of the dock. */
  const arrowTo = async (arrow: string, control: Locator, why: string) => {
    for (let left = await dock.getByRole("button").count() + 1; left > 0 && !(await control.evaluate((element) => element === document.activeElement)); left--) await key(arrow);
    await expectFrame(control, why);
  };
  await key("Tab");
  await expectFrameIn(dock, "after Tab from the DMX map");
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
  for (const [percent, lit] of [["50", { "1/21": 5, "1/27": 128 }], ["100", outputWith(27)]] as const) {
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
  await expectFrame(profile, "after Tab from the dock: the selected type");
  await key("Tab");
  await expectAtFixture(strobe, "after Tab from the library");
  await key("Shift+Tab");
  await expectFrame(profile, "after Shift and Tab from the DMX map");
  await key("Shift+Tab");
  await expectFrameIn(dock, "after Shift and Tab from the library");

  // 9. Another client stores a layout of 12 x 8 cells with the library at the right. Command 2 shows it, and Tab goes through its widgets as they stand there.
  const data = JSON.stringify({ layout: 1, columns: 12, rows: 8, widgets: [{ key: 1, widget: "library", at: [8, 0, 4, 8] }, { key: 2, widget: "map", at: [0, 0, 8, 8] }] });
  expect(await request(ENGINE, { PutScreen: { screen: null, name: "Map left", data } })).toHaveProperty("Screen");
  await expect(widgetOf(page, "Layouts").getByRole("button", { name: "Map left", exact: true })).toBeVisible();
  await key("Meta+2");
  await expect(page.getByRole("group", { name: "Layout Map left", exact: true })).toBeVisible();
  await key("Meta+k");
  await expectFrame(search, "after Command K in the other layout");
  await key("Tab");
  await expectFrameIn(dock, "after Tab from the library at the right");
  await key("Tab");
  await expectAtFixture(strobe, "after Tab from the dock to the map at the left");
  await key("ArrowUp");
  await expectAtFixture(mover, "after an arrow up in the other layout");
  await key("Tab");
  await expectFrameIn(library, "after Tab from the map at the left");

  // 10. Command K opens a collapsed library, in the layout Patch.
  await key("Meta+1");
  await library.getByRole("button", { name: "Collapse Fixture library", exact: true }).click();
  await expect(library).toHaveCount(0);
  await key("Meta+k");
  await expectFrame(search, "after Command K with a collapsed library");
  await expectOutput(outputWith(27), "at the end");
});
