import type { Locator, Page } from "@playwright/test";
import { query, send } from "../api";
import { nameOf, recordCommands, sentBy } from "../commands";
import { type Lit, litAt } from "../delta";
import { actionOf, coloursIn, countLightQuestions, drag, expectFrame, expectWhole, fixturesIn, lightIn, lineOf, middleOf, middleOfRed, openDesk, pictureIn, showLayout, storeLayout, widgetOf, WINDOWS } from "../desk";
import { expect, test } from "../engine";
import { boxOf } from "../layout";
import { afterEngine, fitted, settled } from "../settled";

const OUTPUT = 12;
/** All universes of the garage rig, so each fixture gets DMX. */
const UNIVERSES = [1, 2, 3, 4, 5];
const FULL = 65535;
/** The fixtures of the garage rig that the tests change. */
const [MOVER, UV_WASH, BALL, STROBE] = [1, 3, 4, 5];
const LINES = [1, 2, 3, 4].map((line) => `LED Matrix line ${line}`);
/** Each fixture of the garage rig, in the order of the show. */
const GARAGE = ["Mover", "Haze", "UV wash", "Ball", "Strobe", ...LINES];
/** The first light of LED Matrix line 1. The line has 80 pixels, and each one is a light. */
const FIRST_PIXEL = 18;

type Colour = { red: number; green: number; blue: number };
const RED: Colour = { red: FULL, green: 0, blue: 0 };
const GREEN: Colour = { red: 0, green: FULL, blue: 0 };
const BLUE: Colour = { red: 0, green: 0, blue: FULL };

/** The name of the own layout of these tests. */
const OWN = "Light";
/** The Rig as wide and as high as in the layout Programmer of the mockup, the DMX map below it, and Fixture details. The 6 x 4 cells at the top right are free. */
const BESIDE = [{ widget: "map", at: [0, 4, 18, 12] }, { widget: "details", at: [18, 4, 6, 12] }] as const;
const LARGE = [{ widget: "rig", at: [0, 0, 18, 4] }, ...BESIDE] as const;
/** The Rig at its minimum: 2 x 1.5 cells of 12 x 8. */
const LEAST = [{ widget: "rig", at: [0, 0, 4, 3] }, { widget: "map", at: [4, 0, 16, 16] }, { widget: "details", at: [20, 0, 4, 16] }] as const;

/** What another client does with the light of the garage rig, and what the output sends. */
async function stageOf(engine: string, device: string) {
  expect(await send(engine, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: device, color: "Rgbw" } }, universes: UNIVERSES, rate: null } })).toBe("Accepted");
  const lights = (from: number, count: number) => ({ Members: { members: Array.from({ length: count }, (_, at) => ({ Light: { light: from + at } })) } });
  const light = async (target: { Fixture: { fixture: number } } | ReturnType<typeof lights>, colour: Colour) => {
    expect(await send(engine, { SetIntensity: { target, intensity: FULL } })).toHaveProperty("Grabbed");
    expect(await send(engine, { SetColour: { target, ...colour } })).toHaveProperty("Grabbed");
  };
  return {
    lit: async (): Promise<Lit> => (await litAt(engine, OUTPUT, UNIVERSES)).lit,
    colour: (fixture: number, colour: Colour) => light({ Fixture: { fixture } }, colour),
    pixels: (from: number, count: number, colour: Colour) => light(lights(from, count), colour),
    /** Turns the head of the Mover to a part of its travel, with its beam 45 degrees from the middle. */
    pan: async (part: number) => expect(await send(engine, { SetProperty: { target: { Fixture: { fixture: MOVER } }, value: { Position: { pan: Math.round(part * FULL), tilt: Math.round((140 / 190) * FULL) } } } })).toHaveProperty("Grabbed"),
    release: async () => expect(await send(engine, { Release: { target: null, fade: 0 } })).toBe("Accepted"),
  };
}

/** Each fixture of the garage is dark, but those of `lit`. */
const onlyLit = (lit: Record<string, string>, names = GARAGE) => ({ ...Object.fromEntries(names.map((name) => [name, "dark"])), ...lit });
const expectLight = async (rig: Locator, lit: Record<string, string>, why: string) => expect(await lightIn(rig, Object.keys(lit)), why).toEqual(lit);

/** Exactly the fixtures `names` are selected in the Rig. */
async function expectSelected(rig: Locator, names: string[], why: string) {
  await expect(fixturesIn(rig).and(rig.locator('[aria-selected="true"]')), why).toHaveCount(names.length);
  for (const name of names) await expect(fixturesIn(rig, name), `${why}: ${name}`).toHaveAttribute("aria-selected", "true");
}

const layoutButton = (page: Page, name: string) => widgetOf(page, "Screens").getByRole("button", { name, exact: true });
const pressUndo = (page: Page) => widgetOf(page, "Undo and Redo").getByRole("button", { name: "Undo", exact: true }).click();
/** The names of the commands that the page sends for `act`. */
const commandsFor = async (page: Page, act: () => Promise<void>) =>
  (await sentBy(page, async () => {
    await act();
    await settled(page);
  })).map(nameOf);

// The widget Rig: `rig` in the text of a screen, least 2 x 1.5 cells of 12 x 8. harness/out/b4/slice-rig/CONTRACT.md has the full contract:
// - region "Rig" with the image "Picture of the rig", a canvas with only light and bodies. Over it is the list box "Fixtures": an option for each fixture, with the name of the fixture and `aria-selected`.
//   The box of the option is the body of the fixture, and nothing but its light is in the middle of it;
// - it is the same selection as in the DMX map. No drag starts in the Rig;
// - while Blackout is on, the Rig is dark and says "Blackout";
// - the page asks for the light only while a layout shows an open Rig, 1 time for all of them. `data-frame` of the status is the frame of the light that the picture shows.
test("the widget Rig in an own layout: it shows the light of the output, follows another client and Blackout, and a press selects a fixture here and in the DMX map with no change of a DMX value. With no Rig on the screen the page asks for no light", async ({ page, engine: ENGINE, network, clock }) => {
  const stage = await stageOf(ENGINE, (await network.plug("Strip")).address);
  const questions = countLightQuestions(page);
  /** How many times the page asks for the light while `act` runs. */
  const questionsFor = async (act: () => Promise<void>) => {
    await settled(page);
    const before = questions();
    await act();
    await settled(page);
    return questions() - before;
  };
  const bar = widgetOf(page, "Edit screen");
  const pressIn = (part: Locator, name: string) => part.getByRole("button", { name, exact: true }).click();
  const addRig = async () => {
    await pressIn(bar, "+ Add widget");
    await expect(widgetOf(page, "Add widget").getByRole("button", { name: "Rig", exact: true }), "the Rig is in the list of widgets").toBeVisible();
    await pressIn(widgetOf(page, "Add widget"), "Rig");
    await pressIn(widgetOf(page, "Add widget"), "Close");
  };

  await stage.colour(MOVER, RED);
  await openDesk(page, ENGINE);
  await recordCommands(page);
  const atFull = await stage.lit();
  // By hand from the show file: the dimmers of the Mover are 1/6 and 1/14, and its red is 1/16.
  expect(atFull).toMatchObject({ "1/6": 255, "1/14": 255, "1/16": 255 });

  // 1. The layout Patch has no Rig: a new light gives no question. Then he makes an own layout with a Rig.
  expect(await questionsFor(() => stage.colour(STROBE, BLUE)), "the questions in the layout Patch").toBe(0);
  await pressIn(widgetOf(page, "Screens"), "Screens");
  const menu = page.getByRole("dialog", { name: "Screens", exact: true });
  await menu.getByRole("textbox", { name: "Name of the new screen", exact: true }).fill(OWN);
  await pressIn(menu, "Empty screen");
  await addRig();
  await pressIn(bar, "Done");
  const rig = widgetOf(page, "Rig").first();
  await expect(widgetOf(page, "Rig")).toHaveCount(1);
  await expect(pictureIn(rig)).toBeVisible();
  await expect(fixturesIn(rig)).toHaveCount(GARAGE.length);
  await expectLight(rig, onlyLit({ Mover: "red", Strobe: "blue" }), "the new Rig");

  // 2. The DMX map and Fixture details come to the layout. Another client changes the light, and the Rig follows with no press.
  await storeLayout(ENGINE, OWN, [...LARGE]);
  const map = widgetOf(page, "DMX map");
  await expect(map).toBeVisible();
  await expectLight(rig, onlyLit({ Mover: "red", Strobe: "blue" }), "the Rig in its place");
  await stage.release();
  await expectLight(rig, onlyLit({}), "after a release");
  await stage.colour(STROBE, GREEN);
  await expectLight(rig, onlyLit({ Strobe: "green" }), "the light is on the Strobe");
  await stage.colour(MOVER, BLUE);
  await expectLight(rig, onlyLit({ Strobe: "green", Mover: "blue" }), "the Mover is blue");
  // A panel shows each pixel: the left half of the line is red, and the right half is blue.
  await stage.pixels(FIRST_PIXEL, 40, RED);
  await stage.pixels(FIRST_PIXEL + 40, 40, BLUE);
  expect([await lightIn(rig, LINES, 0.25), await lightIn(rig, LINES, 0.75)], "the 2 halves of line 1").toEqual([onlyLit({ [LINES[0]!]: "red" }, LINES), onlyLit({ [LINES[0]!]: "blue" }, LINES)]);

  // 3. A press selects, in the Rig and in the DMX map. No command goes out, and each byte stays.
  const before = await stage.lit();
  const inMap = (name: string) => map.getByRole("option", { name: new RegExp(`^${name}, `) });
  const press = (name: string, ...modifiers: Array<"Meta" | "Shift">) => fixturesIn(rig, name).click({ modifiers });
  const expectBoth = async (names: string[], why: string) => {
    await expectSelected(rig, names, why);
    await expect(map.getByRole("option", { selected: true }), `${why}: the DMX map`).toHaveCount(names.length);
    for (const name of names) await expect(inMap(name), `${why}: ${name} in the DMX map`).toHaveAttribute("aria-selected", "true");
  };
  const sent = await commandsFor(page, async () => {
    await expectBoth([], "before the first press");
    await press("Mover");
    await expectBoth(["Mover"], "a press");
    await expect(actionOf(page, "Rename"), "the actions work on it").not.toHaveAttribute("aria-disabled", "true");
    await press("Strobe", "Meta");
    await expectBoth(["Mover", "Strobe"], "Command and a press");
    await press("Mover", "Meta");
    await expectBoth(["Strobe"], "Command and a press on a selected one");
    await press(LINES[0]!);
    await press(LINES[2]!, "Shift");
    await expectBoth(LINES.slice(0, 3), "Shift and a press");
    await inMap("UV wash").click();
    await expectBoth(["UV wash"], "a press in the DMX map");
    // A drag in the Rig moves no fixture, also when it ends in the DMX map.
    await drag(page, await middleOf(fixturesIn(rig, "Mover")), await middleOf(inMap("Ball")));
    await expectBoth(["Mover"], "a drag in the Rig");
    // A press in the picture beside all fixtures.
    const { x, y, width, height } = await boxOf(pictureIn(rig));
    const free = await page.evaluate(({ x, y, width, height }) => {
      for (let down = 0.05; down < 1; down += 0.05) for (let across = 0.05; across < 1; across += 0.05) {
        const spot = { x: Math.round(x + width * across), y: Math.round(y + height * down) };
        if (!document.elementFromPoint(spot.x, spot.y)?.closest('[role="option"]')) return spot;
      }
    }, { x, y, width, height });
    expect(free, "the picture has a place beside all fixtures").toBeDefined();
    await page.mouse.click(free!.x, free!.y);
    await expectBoth([], "a press beside all fixtures");
  });
  expect(sent, "the commands of the presses").toEqual([]);
  await afterEngine(stage.lit, "the output after the presses").toEqual(before);

  // 4. Blackout: the Rig is dark and says why. A second press brings the same light back.
  const blackout = widgetOf(page, "Blackout").getByRole("button", { name: "Blackout", exact: true });
  await stage.release();
  await stage.colour(MOVER, RED);
  await expectLight(rig, onlyLit({ Mover: "red" }), "before Blackout");
  await expect(rig).not.toContainText("Blackout");
  await blackout.click();
  await expect(rig).toContainText("Blackout");
  await expectLight(rig, onlyLit({}), "Blackout");
  await blackout.click();
  await expect(rig).not.toContainText("Blackout");
  await expectLight(rig, onlyLit({ Mover: "red" }), "after Blackout");

  // The Rig shows how bright the light is. By hand: at an intensity of 50% the 2 dimmers of the Mover send 128 of 255, and with the Grand Master at 50% too they send 128 × 128 / 255 = 64. Red stays at 255. The numbers of the picture can differ by the rounding.
  const dimmers = async () => { const { "1/6": spot, "1/14": wash, "1/16": red } = await stage.lit(); return [spot, wash, red]; };
  for (const { intensity, master, bytes, why } of [
    { intensity: FULL, master: 255, bytes: [255, 255, 255], why: "full" },
    { intensity: 32768, master: 255, bytes: [128, 128, 255], why: "50%" },
    { intensity: 32768, master: 128, bytes: [64, 64, 255], why: "50% with the Grand Master at 50%" },
    { intensity: FULL, master: 255, bytes: [255, 255, 255], why: "full again" },
  ]) {
    expect(await send(ENGINE, { SetIntensity: { target: { Fixture: { fixture: MOVER } }, intensity } })).toHaveProperty("Grabbed");
    expect(await send(ENGINE, { SetMaster: { level: master } })).toBe("Accepted");
    await afterEngine(dimmers, `the Mover at ${why}`).toEqual(bytes);
    const { Mover: [red, green, blue] } = await coloursIn(rig, ["Mover"]) as { Mover: [number, number, number] };
    expect([Math.abs(red - bytes[0]!) <= 3, green, blue], `the Mover at ${why} in the Rig: red is ${red}`).toEqual([true, 0, 0]);
  }

  // 5. A second Rig at the free place shows the same light and the same selection, and the page asks no more often than for 1.
  const oneRig = await questionsFor(() => stage.colour(MOVER, GREEN));
  expect(oneRig, "the questions with 1 Rig").toBeGreaterThan(0);
  await pressIn(widgetOf(page, "Screens"), "Edit screen");
  await addRig();
  await pressIn(bar, "Done");
  const rigs = widgetOf(page, "Rig");
  await expect(rigs).toHaveCount(2);
  expect(await questionsFor(() => stage.colour(MOVER, BLUE)), "the questions with 2 Rigs").toBe(oneRig);
  await fixturesIn(rigs.last(), "Strobe").click();
  for (const each of await rigs.all()) {
    await expectLight(each, onlyLit({ Mover: "blue" }), "each of 2 Rigs");
    await expectSelected(each, ["Strobe"], "each of 2 Rigs");
  }
  // The load has the pictures of a second and the time of 1 picture, also while the session log is off.
  const pictureLoad = async () => {
    await clock.advance(2000);
    await settled(page);
    const { Load } = (await (await fetch(`http://${ENGINE}/load`)).json()) as { Load: { visualizer: unknown } };
    return Load.visualizer;
  };
  expect(await pictureLoad(), "the load with 2 Rigs").toEqual({ two_d: [{ frames_per_second: expect.any(Number), frame_time: expect.anything() }], three_d: [] });

  // 6. With no Rig on the screen the page asks for nothing: in another layout, and with a collapsed Rig. The Rig that comes back shows the light of now, and not the light from before.
  await layoutButton(page, "Patch").click();
  await expect(rigs).toHaveCount(0);
  expect(await questionsFor(() => stage.colour(MOVER, RED)), "the questions in another layout").toBe(0);
  expect(await pictureLoad(), "the load with no Rig").toEqual({ two_d: [], three_d: [] });
  await layoutButton(page, OWN).click();
  await expect(rigs).toHaveCount(2);
  await expectLight(rig, onlyLit({ Mover: "red" }), "back in the layout");
  await storeLayout(ENGINE, OWN, [{ widget: "rig", at: [0, 0, 6, 16], closed: true }, { widget: "map", at: [0, 0, 24, 16] }]);
  await expect(rigs).toHaveCount(0);
  expect(await questionsFor(() => stage.colour(MOVER, GREEN)), "the questions with a collapsed Rig").toBe(0);
  await page.getByRole("button", { name: "Expand Rig", exact: true }).click();
  await expect(rigs).toHaveCount(1);
  await expectLight(rig, onlyLit({ Mover: "green" }), "the expanded Rig");
});

test("the Rig follows a chase cue by cue, and the beam of the Mover moves from one side to the other while a cue fades to another position", async ({ page, engine: ENGINE, network, clock }) => {
  const stage = await stageOf(ENGINE, (await network.plug("Strip")).address);
  /** The number of the cue stack of now. The number of a removed one does not come back. */
  let stack = 0;
  /** Records what `set` gives as the next cue of the cue stack, or as the first one of a new cue stack. Each cue has the Hold of a new cue, 1 s. */
  const record = async (first: boolean, set: () => Promise<unknown>) => {
    await stage.release();
    await set();
    const answer = await send(ENGINE, first ? "Record" : { RecordCue: { stack } });
    if (first) {
      expect(answer).toHaveProperty("Started");
      stack = (await query(ENGINE)).cues.at(-1)!.stack;
    } else expect(answer).toBe("Accepted");
    await stage.release();
  };
  /** Plays the cue stack as a chase from its first cue. */
  const play = async () => {
    expect(await send(ENGINE, { SetTiming: { stack, timing: "Chase" } })).toBe("Accepted");
    expect(await send(ENGINE, { StopStack: { stack } })).toBe("Accepted");
    expect(await send(ENGINE, { StartStack: { stack } })).toHaveProperty("Started");
  };

  // 1. A chase with 3 cues with no Fade in. By hand from the fixture files: red and green of the Mover are 1/16 and 1/17, and blue of the Strobe is 1/83. The cues track, so a colour stays on until a later cue of the list sets that fixture.
  await record(true, () => stage.colour(MOVER, RED));
  await record(false, () => stage.colour(STROBE, BLUE));
  await record(false, () => stage.colour(MOVER, GREEN));
  await storeLayout(ENGINE, OWN, [{ widget: "rig", at: [0, 0, 24, 12] }]);
  await openDesk(page, ENGINE);
  await layoutButton(page, OWN).click();
  const rig = widgetOf(page, "Rig");
  await expect(fixturesIn(rig)).toHaveCount(GARAGE.length);
  await play();
  /** The channels of the 3 cues, with the values of the output now. */
  const cueNow = async () => { const lit = await stage.lit(); return ["1/16", "1/83", "1/17"].map((channel) => lit[channel] ?? 0); };
  /** The Hold of a new cue, and a moment inside of it, in ms. */
  const [HOLD, INSIDE] = [1000, 400];
  await clock.advance(INSIDE);
  for (const { cue, bytes, lit } of [
    { cue: "cue 1", bytes: [255, 0, 0], lit: { Mover: "red" } },
    { cue: "cue 2", bytes: [255, 255, 0], lit: { Mover: "red", Strobe: "blue" } },
    { cue: "cue 3", bytes: [0, 255, 255], lit: { Mover: "green", Strobe: "blue" } },
    { cue: "cue 1 again", bytes: [255, 0, 0], lit: { Mover: "red" } },
  ]) {
    await afterEngine(cueNow, `${cue} at the output`).toEqual(bytes);
    await expectLight(rig, onlyLit(lit), `${cue} in the Rig`);
    await clock.advance(HOLD);
  }
  expect(await send(ENGINE, { RemoveStack: { stack } })).toBe("Accepted");
  await expectLight(rig, onlyLit({}), "with no cue stack");

  // 2. 2 cues with the Mover in red: its head points to one side, and then to the other. Cue 2 has a Fade in of 2 s, so the beam goes over the stage. The picture has no other red light.
  await record(true, async () => { await stage.colour(MOVER, RED); await stage.pan(1 / 3); });
  await record(false, async () => { await stage.colour(MOVER, RED); await stage.pan(2 / 3); });
  expect(await send(ENGINE, { SetFadeIn: { stack, cue: 2, seconds: 2 } })).toBe("Accepted");
  await play();
  const middles: number[] = [];
  for (const later of [400, 1200, 400, 400, 1000]) {
    await clock.advance(later);
    middles.push(await middleOfRed(rig));
  }
  // By hand: the file of the Mover gives a pan of 540 degrees and a tilt of 190 degrees. A pan of 1/3 is 90 degrees before its middle, and 2/3 is 90 degrees after it. A tilt of 140/190 is 45 degrees after its middle.
  // The Garage show hangs the Mover upside down. So in the 3D view the light goes to x = -sin(pan) × sin(tilt), and x goes to the right. So it is first at the right of the head, and then at the left.
  expect(middles, "the beam goes on to the left").toEqual([...middles].sort((a, b) => b - a));
  expect(new Set(middles).size, "the beam is at another place each time").toBe(middles.length);
  const [picture, head] = [await boxOf(pictureIn(rig)), await boxOf(fixturesIn(rig, "Mover"))];
  const own = (head.x + head.width / 2 - picture.x) / picture.width;
  expect([middles[0]! < own, middles.at(-1)! < own], "the light is first at the right of the head, and then at the left").toEqual([false, true]);
});

test("the Rig follows the patch of another client: a removed fixture, a new one and a new name. The arrows go through all fixtures, Enter opens the name, and the Rig is whole at its minimum in 3 window sizes", async ({ page, engine: ENGINE, network }) => {
  const stage = await stageOf(ENGINE, (await network.plug("Strip")).address);
  await storeLayout(ENGINE, OWN, [...LARGE]);
  await openDesk(page, ENGINE);
  await recordCommands(page);
  await layoutButton(page, OWN).click();
  const rig = widgetOf(page, "Rig");
  const names = async () => (await fixturesIn(rig).evaluateAll((all) => all.map((each) => each.getAttribute("aria-label") ?? each.textContent!.trim()))).sort();
  const expectNames = async (all: string[], why: string) => {
    await settled(page);
    expect(await names(), why).toEqual([...all].sort());
  };
  const key = (name: string) => page.keyboard.press(name);

  // 1. Another client removes the selected Ball. The new bar gets the free number of the Ball, and it is not selected.
  await expectNames(GARAGE, "at the start");
  await fixturesIn(rig, "Ball").click();
  await expectSelected(rig, ["Ball"], "before the Ball goes");
  expect(await send(ENGINE, { Unpatch: { fixtures: [BALL] } })).toBe("Accepted");
  const others = GARAGE.filter((name) => name !== "Ball");
  await expectNames(others, "without the Ball");
  expect(await send(ENGINE, { PatchStrip: { name: "Floor bar", pixels: 10, color: "Rgbw", at: { universe: 1, address: 101 } } })).toEqual({ Patched: { fixture: BALL } });
  await expectNames([...others, "Floor bar"], "with the new bar");
  await expectSelected(rig, [], "after the new bar");
  await stage.colour(BALL, GREEN);
  await expectLight(rig, onlyLit({ "Floor bar": "green" }, [...others, "Floor bar"]), "the new bar at full");
  // Each value is a step. Undo takes back the colour and the intensity of the new bar, then the bar, and then the Ball is there again.
  for (const value of ["Colour", "Intensity"]) {
    await expect(widgetOf(page, "Undo and Redo").getByRole("button", { name: "Undo", exact: true })).toContainText(`Set ${value.toLowerCase()} of 1 fixture`);
    await pressUndo(page);
  }
  await pressUndo(page);
  await expectNames(others, "Undo of the new bar");
  await pressUndo(page);
  await expectNames(GARAGE, "Undo of the removed Ball");
  await stage.release();

  // 2. A new name comes while the fixture has the frame: it stays selected, and the frame stays on it.
  await stage.colour(MOVER, RED);
  await fixturesIn(rig, "UV wash").click();
  await key("Tab");
  await expectFrame(fixturesIn(rig, "UV wash"), "on the selected fixture after the first Tab");
  expect(await send(ENGINE, { Rename: { fixtures: [UV_WASH], name: "Back wash" } })).toBe("Accepted");
  const all = GARAGE.map((name) => (name === "UV wash" ? "Back wash" : name));
  await expectNames(all, "the new name");
  await expectSelected(rig, ["Back wash"], "the new name");
  await expectFrame(fixturesIn(rig, "Back wash"), "after the new name");
  const before = await stage.lit();

  // 3. The arrows go through all fixtures, and select the one with the frame. With as many presses as there are fixtures he is at an end.
  const atFrame = async () => {
    const [name] = await fixturesIn(rig).and(page.locator(":focus")).evaluateAll((found) => found.map((each) => each.getAttribute("aria-label") ?? each.textContent!.trim()));
    expect(name, "a fixture of the Rig has the frame").toBeDefined();
    await expectFrame(fixturesIn(rig, name), `on ${name}`);
    await expectSelected(rig, [name!], `the frame on ${name}`);
    return name!;
  };
  const go = async (arrow: string) => {
    const seen = [await atFrame()];
    for (let press = 1; press < all.length; press++) {
      await key(arrow);
      seen.push(await atFrame());
    }
    return seen;
  };
  const sent = await commandsFor(page, async () => {
    const first = (await go("ArrowLeft")).at(-1)!;
    await key("ArrowLeft");
    expect(await atFrame(), "an arrow left on the first fixture").toBe(first);
    expect([...new Set(await go("ArrowRight"))].sort(), "the fixtures on the way to the right").toEqual([...all].sort());
    // Enter opens the name of the fixture in Fixture details, as in the DMX map.
    const last = await atFrame();
    await key("Enter");
    const name = widgetOf(page, "Fixture details").getByRole("textbox", { name: "Name", exact: true });
    await expect(name).toBeFocused();
    await expect(name).toHaveValue(last);
  });
  expect(sent, "the commands of the arrows and of Enter").toEqual([]);
  await afterEngine(stage.lit, "the output after the keys").toEqual(before);

  // 4. The Rig in its place and at its minimum, in each window: it is whole, each fixture is in the picture, a press on its middle reaches it, and its light shows.
  for (const size of WINDOWS) {
    await page.setViewportSize(size);
    for (const { widgets, where } of [{ widgets: LEAST, where: "at its minimum" }, { widgets: LARGE, where: "in its place" }]) {
      const why = `the Rig ${where} at ${size.width} x ${size.height}`;
      await storeLayout(ENGINE, OWN, [...widgets]);
      await settled(page);
      await fitted(page);
      await expectWhole(page, ["Rig"]);
      await expectNames(all, why);
      const picture = await boxOf(pictureIn(rig));
      const lost = await fixturesIn(rig).evaluateAll((options, { x, y, width, height }) => options.filter((option) => {
        const box = option.getBoundingClientRect();
        const isInside = box.left >= x - 0.5 && box.right <= x + width + 0.5 && box.top >= y - 0.5 && box.bottom <= y + height + 0.5;
        return !isInside || document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)?.closest('[role="option"]') !== option;
      }).map((option) => option.getAttribute("aria-label") ?? option.textContent), picture);
      expect(lost, `${why}: the fixtures that he cannot press`).toEqual([]);
      await expectLight(rig, onlyLit({ Mover: "red" }, all), why);
      await fixturesIn(rig, "Strobe").click();
      await expectSelected(rig, ["Strobe"], why);
      await expectLight(rig, onlyLit({ Mover: "red" }, all), `${why}, with a selected fixture`);
      await fixturesIn(rig, "Haze").click();
      await expectSelected(rig, ["Haze"], why);
    }
  }
  expect((await query(ENGINE)).patch.map(({ name }) => name).sort(), "the patch at the end").toEqual([...all].sort());
});

/** Opens the layout Programmer of the desk. It has the Rig, Channels and Selection. */
async function openProgrammer(page: Page, engine: string) {
  await openDesk(page, engine);
  await widgetOf(page, "Screens").getByRole("button", { name: "Programmer", exact: true }).click();
  await expect(widgetOf(page, "Channels")).toBeVisible();
  return { channels: widgetOf(page, "Channels"), selection: widgetOf(page, "Selection") };
}
const cardIn = (selection: Locator, list: "Groups" | "Fixtures", name: string) => selection.getByRole("listbox", { name: list, exact: true }).getByRole("option", { name, exact: true });
const cardsOn = (selection: Locator, list: "Groups" | "Fixtures") => selection.getByRole("listbox", { name: list, exact: true }).locator('[aria-selected="true"]').evaluateAll((cards) => cards.map((card) => card.getAttribute("aria-label")));
const groupsOf = async (engine: string) => (await query(engine)).groups.map(({ name, members }) => [name, members.length]);

test("the widget Selection: numbers, Previous, Next, Odd and Invert select fixtures. The selected fixtures go into a new group with its name open, a group with no fixture can be made, renamed and removed. Each change is 1 Undo, and no DMX value changes", async ({ page, engine: ENGINE, network }) => {
  const stage = await stageOf(ENGINE, (await network.plug("Strip")).address);
  const { selection } = await openProgrammer(page, ENGINE);
  const before = await stage.lit();
  const fixtures = () => cardsOn(selection, "Fixtures");
  const press = (name: string) => selection.getByRole("button", { name, exact: true }).click();
  const numbers = selection.getByRole("textbox", { name: "Select fixtures by their numbers" });

  await numbers.fill("1, 3 to 5");
  await numbers.press("Enter");
  await expect.poll(fixtures).toEqual(["Mover", "UV wash", "Ball", "Strobe"]);
  await expect(selection).toContainText("4 of 9 fixtures");
  await press("Odd");
  await expect.poll(fixtures).toEqual(["Mover", "Ball"]);
  await press("Invert");
  await expect.poll(fixtures).toEqual(GARAGE.filter((name) => name !== "Mover" && name !== "Ball"));
  // The line of actions names a selection in short: a count, or 1 name with its numbers.
  await expect(widgetOf(page, "Actions")).toContainText("7 fixtures");
  // Escape, and a selection in another way, empty a field with wrong numbers.
  for (const empty of [() => numbers.press("Escape"), () => cardIn(selection, "Fixtures", "UV wash").click(), () => press("Next")]) {
    await numbers.fill("2, 999");
    await numbers.press("Enter");
    await expect(page.getByRole("status").filter({ hasText: "Number 999: no fixture" })).toBeVisible();
    await expect(numbers).toHaveValue("2, 999");
    await expect(numbers).toHaveAttribute("aria-invalid", "true");
    await empty();
    await expect(numbers).toHaveValue("");
    await expect(numbers).toHaveAttribute("aria-invalid", "false");
    await expect(page.getByText("Number 999: no fixture")).toHaveCount(0);
  }
  await numbers.fill("6 to 9");
  await numbers.press("Enter");
  await expect(widgetOf(page, "Actions")).toContainText("LED Matrix line 1 to 4");
  await cardIn(selection, "Fixtures", "Mover").click();
  await press("Next");
  await expect.poll(fixtures).toEqual(["Haze"]);
  await press("Previous");
  await expect.poll(fixtures).toEqual(["Mover"]);

  // 3 fixtures into a new group. Its name is open.
  await cardIn(selection, "Fixtures", "UV wash").click({ modifiers: ["Meta"] });
  await cardIn(selection, "Fixtures", "Strobe").click({ modifiers: ["Meta"] });
  await actionOf(page, "Save group").click();
  await press("New group");
  const name = selection.getByRole("textbox", { name: "Name of the group" });
  await expect(name).toBeFocused();
  await page.keyboard.type("Front");
  await page.keyboard.press("Enter");
  await expect.poll(() => groupsOf(ENGINE)).toEqual([["Front", 3]]);
  await expect(cardIn(selection, "Groups", "Front")).toContainText("3 fixtures");
  await expect.poll(fixtures).toEqual(["Mover", "UV wash", "Strobe"]);
  await expect(selection).toContainText("1 group, 3 of 9 fixtures");

  // 1 more fixture into the group, with the key and a press on its card.
  await cardIn(selection, "Fixtures", "Ball").click();
  await expect.poll(() => cardsOn(selection, "Groups")).toEqual([]);
  await page.keyboard.press("g");
  await expect(cardIn(selection, "Groups", "Front")).toContainText("Add 1 here");
  await cardIn(selection, "Groups", "Front").click();
  await expect.poll(() => groupsOf(ENGINE)).toEqual([["Front", 4]]);
  await expect.poll(() => cardsOn(selection, "Groups")).toEqual(["Front"]);
  await pressUndo(page);
  await expect.poll(() => groupsOf(ENGINE)).toEqual([["Front", 3]]);
  // The same with the keys only: the arrows go past the other fixtures to the groups while the Ball waits, and Return on a group stores it there.
  await cardIn(selection, "Fixtures", "Ball").click();
  await page.keyboard.press("g");
  await expect(lineOf(page)).toContainText("Click a group or New group, or Return");
  for (const arrow of ["ArrowLeft", "ArrowLeft", "ArrowLeft", "ArrowLeft", "ArrowRight"]) await page.keyboard.press(arrow);
  await expect(cardIn(selection, "Groups", "Front")).toBeFocused();
  await expect(cardIn(selection, "Groups", "Front")).toContainText("Add 1 here");
  await page.keyboard.press("Enter");
  await expect.poll(() => groupsOf(ENGINE)).toEqual([["Front", 4]]);
  await pressUndo(page);
  await expect.poll(() => groupsOf(ENGINE)).toEqual([["Front", 3]]);
  await cardIn(selection, "Groups", "Front").click();

  // A new name keeps the group selected.
  await page.keyboard.press("w");
  await expect(name).toBeFocused();
  await page.keyboard.type("Back");
  await page.keyboard.press("Enter");
  await expect.poll(() => groupsOf(ENGINE)).toEqual([["Back", 3]]);
  await expect.poll(() => cardsOn(selection, "Groups")).toEqual(["Back"]);

  // With nothing that waits, New group takes the selected fixtures, and its name says what it has.
  await cardIn(selection, "Fixtures", "Ball").click();
  await press("New group");
  await expect(name).toHaveValue("Ball");
  await expect(name).toBeFocused();
  await page.keyboard.press("Enter");
  await expect.poll(() => groupsOf(ENGINE)).toEqual([["Back", 3], ["Ball", 1]]);
  expect(await send(ENGINE, { SetProperty: { target: { Group: { group: "Ball" } }, value: { Intensity: FULL } } })).toHaveProperty("Grabbed");
  const ball = Object.fromEntries([36, 41, 45, 49, 53, 57, 61, 65, 69, 73, 77].map((channel) => [`1/${channel}`, 255]));
  await expect.poll(stage.lit).toEqual({ ...before, ...ball });
  await stage.release();
  await expect.poll(stage.lit).toEqual(before);
  await actionOf(page, "Remove group").click();
  await expect.poll(() => groupsOf(ENGINE)).toEqual([["Back", 3]]);

  // With no selected fixture, it makes an empty one.
  await cardIn(selection, "Fixtures", "Ball").click();
  await cardIn(selection, "Fixtures", "Ball").click({ modifiers: ["Meta"] });
  await expect.poll(fixtures).toEqual([]);
  await press("New group");
  await expect(name).toBeFocused();
  await page.keyboard.type("Movers");
  await page.keyboard.press("Enter");
  await expect.poll(() => groupsOf(ENGINE)).toEqual([["Back", 3], ["Movers", 0]]);
  await expect(cardIn(selection, "Groups", "Movers")).toContainText("No fixtures");
  await actionOf(page, "Remove group").click();
  await expect.poll(() => groupsOf(ENGINE)).toEqual([["Back", 3]]);
  // All has no haze machine.
  await cardIn(selection, "Groups", "All").click();
  await expect.poll(fixtures).toEqual(GARAGE.filter((name) => name !== "Haze"));
  await expect(actionOf(page, "Remove group")).toHaveAttribute("aria-disabled", "true");
  expect(await stage.lit()).toEqual(before);
});

/** The bytes of the garage rig at rest, and those of the Mover at full: its intensity and its shutter. */
const REST = { "1/1": 128, "1/3": 128, "1/21": 5, "1/31": 128, "1/33": 96 };
const MOVER_FULL = { "1/6": 255, "1/14": 255 };
/** An intensity with no colour gives white. */
const MOVER_WHITE = { ...MOVER_FULL, "1/19": 255 };
/** Drags on the colour wheel to its rim at the top and past it: full red. */
const dragToRed = async (page: Page, wheel: Locator) => { const { x, y, width } = (await wheel.boundingBox())!; const middle = Math.round(x + width / 2); await drag(page, { x: middle, y: Math.round(y + 8) }, { x: middle, y: Math.round(y - 8) }); };

test("the widget Channels: the intensity and the colour of the selected fixtures with a drag, a typed number and the value field. It follows another client, releases a value, and a group keeps its fixtures lit after a new name and after its end, and a cue keeps the values of a group with no fixture", async ({ page, engine: ENGINE, network }) => {
  const stage = await stageOf(ENGINE, (await network.plug("Strip")).address);
  const { channels, selection } = await openProgrammer(page, ENGINE);
  const lit = () => stage.lit();
  const fixture = (name: string) => cardIn(selection, "Fixtures", name);
  const pickThree = async () => {
    await fixture("Mover").click();
    await fixture("UV wash").click({ modifiers: ["Meta"] });
    await fixture("Strobe").click({ modifiers: ["Meta"] });
  };
  const intensity = channels.getByRole("slider", { name: "Intensity", exact: true });
  const wheel = channels.getByRole("application", { name: /^Colour: hue/ });
  const field = widgetOf(page, "Actions").getByRole("textbox", { name: "Type a value" });
  /** Drags the fader to its top, past the end of its track. */
  const toFull = async () => { const from = await middleOf(intensity); await drag(page, from, { x: from.x, y: from.y - 600 }); };
  const type = async (text: string) => { await field.fill(text); await field.press("Enter"); };

  await expect(channels).toContainText("Select a group or fixture");
  expect(await lit()).toEqual(REST);

  await fixture("Mover").click();
  await expect(channels.getByRole("tab")).toHaveText(["All", "Intensity", "Colour", "Position", "Beam", "Other"]);
  expect(await lit()).toEqual(REST);
  await toFull();
  await expect.poll(lit).toEqual({ ...REST, ...MOVER_WHITE });
  await expect(fixture("Mover")).toContainText("100%");

  // He types a number on the fader.
  await intensity.focus();
  await page.keyboard.press("4");
  await page.keyboard.press("0");
  await page.keyboard.press("Enter");
  await expect.poll(lit).toEqual({ ...REST, ...MOVER_WHITE, "1/6": 102, "1/14": 102 });

  // 3 fixtures with different values, and 1 value for all of them. The Strobe had no colour, so it is white.
  await pickThree();
  await expect(intensity).toHaveAttribute("aria-valuetext", "mixed");
  await toFull();
  await expect.poll(lit).toEqual({ ...REST, ...MOVER_WHITE, "1/27": 255, "1/84": 255, "1/85": 255 });

  // Red at the top of the wheel. The UV wash has no colour.
  await dragToRed(page, wheel);
  await expect.poll(lit).toEqual({ ...REST, ...MOVER_FULL, "1/8": 18, "1/16": 255, "1/27": 255, "1/81": 255 });
  await channels.getByRole("button", { name: "Release Intensity" }).click();
  await expect.poll(async () => { const { "1/6": mover, "1/27": wash } = await lit(); return [mover, wash]; }).toEqual([undefined, undefined]);
  await stage.release();
  await expect.poll(lit).toEqual(REST);

  // Another client sets the Mover to blue: the fader and the wheel follow.
  await fixture("Mover").click();
  await stage.colour(MOVER, BLUE);
  await expect(intensity).toHaveAttribute("aria-valuenow", "100");
  await expect(wheel).toHaveAccessibleName(/hue 67, strength 100/);
  await stage.release();

  // The value field, with a text that is no number first.
  const numbers = selection.getByRole("textbox", { name: "Select fixtures by their numbers" });
  await numbers.fill("1 to 3");
  await numbers.press("Enter");
  await type("x");
  await expect(field).toHaveAccessibleDescription("0 to 100 · 2 values: 20 to 80");
  await expect(field).toBeFocused();
  await type("50");
  await expect.poll(lit).toEqual({ ...REST, ...MOVER_WHITE, "1/6": 128, "1/14": 128, "1/27": 128 });
  await stage.release();

  // After a press on a palette, Enter in the field sets the value and does nothing else: Edit of Palettes stays off.
  const palettes = widgetOf(page, "Palettes");
  await palettes.getByRole("button", { name: "Add 10 colours" }).click();
  await palettes.getByRole("button", { name: /^Violet/ }).click();
  await type("50");
  await expect(palettes.getByRole("button", { name: "Edit the palettes of Colour" })).toHaveAttribute("aria-pressed", "false");
  await stage.release();

  // The values of a group. Its new name and its end change no light.
  await pickThree();
  await page.keyboard.press("g");
  await selection.getByRole("button", { name: "New group", exact: true }).click();
  await expect(selection.getByRole("textbox", { name: "Name of the group" })).toBeFocused();
  await page.keyboard.type("Front");
  await page.keyboard.press("Enter");
  await expect(cardIn(selection, "Groups", "Front")).toHaveAttribute("aria-selected", "true");
  await type("20 to 80");
  await expect.poll(async () => { const { "1/6": mover, "1/27": wash } = await lit(); return [mover, wash].map(Number).sort((a, b) => a - b); }, "the engine spreads the values over the group").toEqual([51, 128]);
  await toFull();
  await dragToRed(page, wheel);
  const front = { ...REST, ...MOVER_FULL, "1/8": 18, "1/16": 255, "1/27": 255, "1/81": 255 };
  await expect.poll(lit).toEqual(front);
  await page.keyboard.press("w");
  await page.keyboard.type("Back");
  await page.keyboard.press("Enter");
  await expect(cardIn(selection, "Groups", "Back")).toHaveAttribute("aria-selected", "true");
  expect(await lit()).toEqual(front);
  await actionOf(page, "Remove group").click();
  await expect(cardIn(selection, "Groups", "Back")).toHaveCount(0);
  expect(await lit()).toEqual(front);

  // All fixtures.
  await stage.release();
  await cardIn(selection, "Groups", "All").click();
  await type("100");
  await expect.poll(async () => { const now = await lit(); return ["1/6", "1/14", "1/27", "1/36"].map((channel) => now[channel]); }).toEqual([255, 255, 255, 255]);

  // A group with no fixture keeps its values in a cue, and the fixture that comes into it shows them.
  await stage.release();
  await cardIn(selection, "Groups", "All").click({ modifiers: ["Meta"] });
  await expect(cardIn(selection, "Groups", "All")).toHaveAttribute("aria-selected", "false");
  await selection.getByRole("button", { name: "New group", exact: true }).click();
  await expect(selection.getByRole("textbox", { name: "Name of the group" })).toBeFocused();
  await page.keyboard.type("Movers");
  await page.keyboard.press("Enter");
  await expect(cardIn(selection, "Groups", "Movers")).toHaveAttribute("aria-selected", "true");
  await type("60");
  await expect(intensity).toHaveAttribute("aria-valuenow", "60");
  await dragToRed(page, wheel);
  await expect(channels.getByRole("slider", { name: "Red", exact: true })).toHaveAttribute("aria-valuenow", "100");
  await expect(intensity).toHaveAttribute("aria-valuenow", "60");
  expect(await lit()).toEqual(REST);
  await actionOf(page, "Save as new cue").click();
  await widgetOf(page, "Page").getByRole("option", { name: "Free cell, column 1, row 1", exact: true }).click();
  await expect.poll(async () => (await query(ENGINE)).programmer.groups).toEqual([]);
  expect(await lit()).toEqual(REST);
  await fixture("Mover").click();
  await page.keyboard.press("g");
  await cardIn(selection, "Groups", "Movers").click();
  await expect.poll(lit).toEqual({ ...REST, "1/6": 153, "1/14": 153, "1/8": 18, "1/16": 255 });

  for (const size of WINDOWS) {
    await page.setViewportSize(size);
    await expectWhole(page, ["Rig", "Channels", "Selection", "Actions"]);
    await expect(fixture("LED Matrix line 4"), "the last card is in view").toBeInViewport({ ratio: 1 });
  }
  await expect(channels.getByText("More below"), "in the smallest window Channels says that it has more below").toBeVisible();
});

/** The values of these channels. A channel that is not in the output is 0. */
const bytesOf = (lit: Lit, ...channels: string[]) => channels.map((channel) => lit[channel] ?? 0);

test("the tabs of Channels: a typed number sets a channel that the tab shows, and back on All it still sets this channel", async ({ page, engine: ENGINE, network }) => {
  const stage = await stageOf(ENGINE, (await network.plug("Strip")).address);
  const { channels, selection } = await openProgrammer(page, ENGINE);
  const value = widgetOf(page, "Actions").locator(".f-value");
  const tab = (name: string) => channels.getByRole("tab", { name, exact: true });
  const ON = ["1/1", "1/6", "1/16", "1/18"];
  await cardIn(selection, "Fixtures", "Mover").click();
  for (const { used, name, target, first, second } of [
    { used: "Blue", name: "Intensity", target: "Intensity", first: [128, 51, 0, 255], second: [128, 153, 0, 255] },
    { used: "Blue", name: "Colour", target: "Blue", first: [128, 255, 0, 51], second: [128, 255, 0, 153] },
    { used: "Intensity", name: "Colour", target: "Red", first: [128, 255, 51, 0], second: [128, 255, 153, 0] },
    { used: "Blue", name: "Position", target: "Pan", first: [9, 255, 0, 255], second: [28, 255, 0, 255] },
  ]) {
    await channels.getByRole("slider", { name: used, exact: true }).focus();
    await page.keyboard.press("End");
    await tab(name).click();
    await expect(value, `${used}, then the tab ${name}`).toContainText(target);
    await page.keyboard.type("20");
    await page.keyboard.press("Enter");
    await expect.poll(async () => bytesOf(await stage.lit(), ...ON), `${used}, then 20 on the tab ${name}`).toEqual(first);
    await expect(tab(name)).toHaveAttribute("aria-selected", "true");
    await tab("All").click();
    await expect(value, `${target}, back on All`).toContainText(target);
    await page.keyboard.type("60");
    await page.keyboard.press("Enter");
    await expect.poll(async () => bytesOf(await stage.lit(), ...ON), `${target}, then 60 on All`).toEqual(second);
    await stage.release();
  }

  // The frame of the keyboard stays on a tab when a tab gets its mark for programmed values.
  await tab("All").focus();
  await page.keyboard.press("ArrowDown");
  await expectFrame(tab("Intensity"), "on the tab Intensity");
  await stage.colour(MOVER, RED);
  await expect(tab("Colour").getByTestId("held")).toBeVisible();
  await expectFrame(tab("Intensity"), "after the mark of the tab Colour");
  await stage.release();

  // Another selection on the same tab: the first channel of the tab.
  await tab("Colour").click();
  await cardIn(selection, "Fixtures", "Ball").click();
  await expect(value).toContainText("Red");
  await expect(channels.locator("[data-target]")).toHaveText(/Red/);
});

test("the widget Channels goes on when the selection goes from the Mover, with a palette, to a pixel panel with fewer tabs", async ({ page, engine: ENGINE }) => {
  const panel = { columns: 16, rows: 8, color: "Rgb", wiring: { corner: "TopLeft", wire: "Zigzag", along: "Rows", split: "FullPixels" } } as const;
  expect(await send(ENGINE, { PatchPanel: { name: "Pixel panel", panel, at: { universe: 6, address: 1 }, quantity: 1 } })).toEqual({ Patched: { fixture: 10 } });
  let { channels, selection } = await openProgrammer(page, ENGINE);
  const pick = (name: string) => cardIn(selection, "Fixtures", name).click();
  const palettes = widgetOf(page, "Palettes");
  await pick("Mover");
  await channels.getByRole("slider", { name: "Pan", exact: true }).focus();
  await page.keyboard.press("End");
  await palettes.getByRole("button", { name: "Save Position" }).click();
  await page.keyboard.press("Enter");
  expect(await send(ENGINE, { Release: { target: null, fade: 0 } })).toBe("Accepted");

  // A new page, as an operator has it after a start of the desk (t301).
  ({ channels, selection } = await openProgrammer(page, ENGINE));
  await pick("Pixel panel");
  // Odd rows keeps the 1st, 3rd, 5th … of the rows that have selected pixels, as Odd does with the pixels. The panel has 16 columns and 8 rows.
  const pixels = channels.getByRole("region", { name: "Pixels" });
  for (const [button, shown] of [["Right half", "64 of 128"], ["Odd rows", "32 of 128"], ["Odd rows", "16 of 128"], ["All", "All 128"]] as const) {
    await pixels.getByRole("button", { name: button, exact: true }).click();
    await expect(pixels.getByRole("status"), button).toHaveText(shown);
  }
  await page.getByRole("button", { name: "Expand FX" }).click();
  await widgetOf(page, "FX").getByRole("button", { name: "Plasma", exact: true }).click();
  await pick("Mover");
  await page.getByRole("button", { name: "Expand Palettes" }).click();
  await palettes.getByRole("button", { name: /^Position 1/ }).first().click();
  await expect(channels.getByRole("tab", { name: "Position", exact: true }).getByTestId("held")).toBeVisible();
  // The order of the effects depends on the selections before it: the change is made 4 times.
  for (const turn of [1, 2, 3, 4]) {
    await pick("Pixel panel");
    await expect(channels.getByRole("tab"), `the pixel panel, turn ${turn}`).toHaveText(["All", "Intensity", "Colour"]);
    await pick("Mover");
    await expect(channels.getByRole("tab"), `the Mover, turn ${turn}`).toHaveCount(6);
  }

  // The Library draws a cue stack as its button does, so the pixel panel is large there between the other fixtures.
  expect(await send(ENGINE, { Release: { target: null, fade: 0 } })).toBe("Accepted");
  expect(await send(ENGINE, { SetColour: { target: { Fixture: { fixture: 10 } }, red: 65535, green: 0, blue: 0 } })).toHaveProperty("Grabbed");
  expect(await send(ENGINE, "Record")).toHaveProperty("Started");
  await showLayout(page, "Show");
  /** The part of the picture in the Library that is red, from 0 to 1. */
  const red = () => widgetOf(page, "Library").getByRole("option", { name: "Cue stack 1", exact: true }).locator("canvas").evaluate((canvas: HTMLCanvasElement) => {
    const { data } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
    return data.filter((value, at) => at % 4 === 0 && value > 200 && data[at + 1]! < 60 && data[at + 2]! < 60).length / (data.length / 4);
  });
  await afterEngine(red, "the part of the pixel panel in the picture").toBeGreaterThan(0.01);
});

test("the widget Channels: position, gobos, prism, strobe and colour wheel of the Mover, each part of a colour with several fixtures, a colour on dark fixtures, and Remove group asks when a cue uses the group", async ({ page, engine: ENGINE, network }) => {
  const stage = await stageOf(ENGINE, (await network.plug("Strip")).address);
  const { channels, selection } = await openProgrammer(page, ENGINE);
  const fixture = (name: string) => cardIn(selection, "Fixtures", name);
  const bytes = (...on: string[]) => async () => bytesOf(await stage.lit(), ...on);
  const fader = (name: string) => channels.getByRole("slider", { name, exact: true });
  /** Types a number on a fader. */
  const type = async (name: string, number: string) => { await fader(name).focus(); await page.keyboard.type(number); await page.keyboard.press("Enter"); };
  const range = (control: string, name: string) => channels.getByRole("group", { name: control, exact: true }).getByRole("button", { name, exact: true });

  // Red alone on 3 dark fixtures: each one gets its intensity too.
  await fixture("Mover").click();
  await fixture("Ball").click({ modifiers: ["Meta"] });
  await fixture("Strobe").click({ modifiers: ["Meta"] });
  await type("Red", "100");
  await expect.poll(bytes("1/6", "1/16", "1/17", "1/36", "1/81", "1/82")).toEqual([255, 255, 0, 255, 255, 0]);
  await expect(fixture("Strobe")).toContainText("100%");

  // Other greens, then 1 red for all: each fixture keeps its green.
  await fixture("Mover").click();
  await type("Green", "50");
  await expect.poll(bytes("1/16", "1/17", "1/82")).toEqual([255, 128, 0]);
  await fixture("Strobe").click({ modifiers: ["Meta"] });
  await expect(fader("Green")).toHaveAttribute("aria-valuetext", "mixed");
  await expect(fader("Red")).toHaveAttribute("aria-valuenow", "100");
  await type("Red", "50");
  await expect.poll(bytes("1/16", "1/17", "1/81", "1/82")).toEqual([128, 128, 128, 0]);
  // The colour has 1 release button: Red, Green and Blue go together. White is a value of its own.
  await expect(channels.getByRole("button", { name: /^Release (Red|Green|Blue)$/ })).toHaveCount(0);
  await type("White", "40");
  await expect.poll(bytes("1/19")).toEqual([102]);
  await channels.getByRole("button", { name: "Release colour", exact: true }).click();
  await expect.poll(bytes("1/6", "1/16", "1/17", "1/19", "1/81", "1/82")).toEqual([255, 0, 0, 102, 0, 0]);
  await channels.getByRole("button", { name: "Release White", exact: true }).click();
  await expect.poll(bytes("1/19")).toEqual([255]);
  // An intensity that he set stays, also with a new colour.
  await fixture("Strobe").click();
  await type("Intensity", "0");
  await type("Blue", "100");
  await expect.poll(bytes("1/81", "1/83")).toEqual([0, 0]);

  // The middle of the pad, then the 2 numbers in degrees.
  await fixture("Mover").click();
  const pad = channels.getByRole("application", { name: /^Pan and tilt/ });
  // Not rounded to whole pixels: on this small pad 1 pixel is 1 %.
  const box = (await pad.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect.poll(bytes("1/1", "1/3")).toEqual([128, 128]);
  await expect(fader("Pan")).toHaveAttribute("aria-valuetext", "270°");
  // The press gave the pad the arrows.
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Shift+ArrowUp");
  await expect.poll(bytes("1/1", "1/3")).toEqual([130, 153]);
  await type("Pan", "135");
  await type("Tilt", "190");
  await expect.poll(bytes("1/1", "1/3", "1/4")).toEqual([64, 255, 255]);
  await expect(pad).toHaveAccessibleName("Pan and tilt: pan 135°, tilt 190°. Enter, then arrows move");
  await expect(channels).toContainText("0°: end stop");
  await expect(widgetOf(page, "Programmer values")).toContainText("Pan 135°, tilt 190° from the end stop");
  // The tab Position has a large pad: at least 2 thirds of the height of the channels.
  const heightOf = async (part: Locator) => (await part.boundingBox())!.height;
  await channels.getByRole("tab", { name: "Position", exact: true }).click();
  expect(await heightOf(pad)).toBeGreaterThan((await heightOf(channels.getByRole("region", { name: "Position", exact: true }).locator(".."))) * 2 / 3);
  await channels.getByRole("tab", { name: "All", exact: true }).click();

  // Ranges by their picture, colour and name.
  await range("Gobo wheel", "Gobo 4").click();
  await expect.poll(bytes("1/10")).toEqual([42]);
  await expect(range("Gobo wheel", "Gobo 4")).toHaveAttribute("aria-pressed", "true");
  await range("Prism", "Prism").click();
  await expect.poll(bytes("1/13")).toEqual([69]);
  await range("Colour wheel", "Red").click();
  await expect.poll(bytes("1/8")).toEqual([18]);
  // The spot and the wash have a strobe each.
  await range("Spot: strobe", "Strobe").click();
  await expect.poll(bytes("1/7", "1/15")).toEqual([130, 0]);
  await range("Wash: strobe", "Strobe").click();
  await expect.poll(bytes("1/7", "1/15")).toEqual([130, 130]);
  await range("Spot: strobe", "Off").click();
  await expect.poll(bytes("1/7", "1/15")).toEqual([4, 130]);
  // A gobo that shakes, the wheel that turns, and the gobo again.
  await range("Gobo wheel", "Gobo 4 shake").click();
  await expect.poll(bytes("1/10")).toEqual([113]);
  await expect(range("Gobo wheel", "Gobo 4 shake")).toHaveAttribute("aria-pressed", "true");
  await range("Gobo wheel", "Wheel clockwise").click();
  await expect.poll(bytes("1/10")).toEqual([174]);
  await range("Gobo wheel", "Gobo 4").click();
  await expect.poll(bytes("1/10")).toEqual([42]);
  await range("Gobo rotation", "Clockwise").click();
  await expect.poll(bytes("1/11")).toEqual([69]);
  await range("Prism", "Clockwise").click();
  await expect.poll(bytes("1/13")).toEqual([193]);
  await range("Prism", "Prism").click();
  await expect.poll(bytes("1/13")).toEqual([69]);
  await range("Gobo wheel", "Gobo 4 shake").click();
  await channels.getByRole("button", { name: "Release Gobo wheel" }).click();
  await expect.poll(bytes("1/10")).toEqual([0]);
  await channels.getByRole("tab", { name: "Beam" }).click();
  await range("Static gobo", "Gobo 1").click();
  await expect(range("Static gobo", "Gobo 1")).toHaveAttribute("aria-pressed", "true");
  await channels.getByRole("tab", { name: "All" }).click();

  // Pan and tilt are 1 value of the engine, with 1 release button.
  await expect(channels.getByRole("button", { name: /^Release (Pan|Tilt|Fan)$/ })).toHaveCount(0);
  await channels.getByRole("button", { name: "Release position", exact: true }).click();
  await expect.poll(bytes("1/1", "1/3")).toEqual([128, 128]);

  // 2 fixtures that look at other places: a drag turns both by the same way. The Mover pans 540 degrees and the Ball too.
  await type("Pan", "270");
  await fixture("Ball").click();
  await type("Pan", "135");
  await fixture("Mover").click({ modifiers: ["Meta"] });
  await expect(fader("Pan")).toHaveAttribute("aria-valuetext", "mixed");
  await expect.poll(bytes("1/1", "1/31")).toEqual([128, 64]);
  // With the keys only: Enter, then each arrow turns both by the same step, and a held arrow is 1 Undo. Escape ends it.
  await pad.focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowRight");
  await expect.poll(bytes("1/1", "1/31")).toEqual([130, 66]);
  await page.keyboard.press("Shift+ArrowLeft");
  await expect.poll(bytes("1/1", "1/31")).toEqual([104, 40]);
  for (let repeat = 0; repeat < 3; repeat++) await page.keyboard.down("ArrowRight");
  await page.keyboard.up("ArrowRight");
  await expect.poll(bytes("1/1", "1/31")).toEqual([112, 48]);
  await page.keyboard.press("Meta+z");
  await expect.poll(bytes("1/1", "1/31")).toEqual([104, 40]);
  await page.keyboard.press("Shift+ArrowRight");
  await page.keyboard.press("ArrowLeft");
  await expect.poll(bytes("1/1", "1/31")).toEqual([128, 64]);
  await page.keyboard.press("Escape");
  await page.keyboard.press("ArrowRight");
  await expect(pad).not.toBeFocused();
  await expect.poll(bytes("1/1", "1/31")).toEqual([128, 64]);
  const { width } = (await pad.boundingBox())!;
  const from = await middleOf(pad);
  await drag(page, from, { x: Math.round(from.x + width / 4), y: from.y });
  await expect.poll(async () => { const [mover, ball] = await bytes("1/1", "1/31")(); return [Math.abs(mover! - 192) <= 3, Math.abs(ball! - 128) <= 3, Math.abs(mover! - ball! - 64) <= 1]; }).toEqual([true, true, true]);

  // A cue uses the group: Remove group asks 1 time.
  await fixture("Mover").click();
  await page.keyboard.press("g");
  await selection.getByRole("button", { name: "New group", exact: true }).click();
  await expect(selection.getByRole("textbox", { name: "Name of the group" })).toBeFocused();
  // A click in the field keeps the default name selected, so typing replaces it.
  await selection.getByRole("textbox", { name: "Name of the group" }).click();
  await page.keyboard.type("Front");
  await page.keyboard.press("Enter");
  await expect(cardIn(selection, "Groups", "Front")).toHaveAttribute("aria-selected", "true");
  await type("Intensity", "100");
  expect(await send(ENGINE, { SetGroup: { name: "Front", members: [] } })).toBe("Accepted");
  await expect(cardIn(selection, "Groups", "Front")).toContainText("No fixtures");
  expect(await send(ENGINE, { SetProperty: { target: { Group: { group: "Front" } }, value: { Intensity: FULL } } })).toBe("Accepted");
  expect(await send(ENGINE, "Record")).not.toHaveProperty("Refused");
  await actionOf(page, "Remove group").click();
  await expect(actionOf(page, "Confirm")).toBeFocused();
  expect(await groupsOf(ENGINE)).toEqual([["Front", 0]]);
  await actionOf(page, "Confirm").click();
  await expect.poll(() => groupsOf(ENGINE)).toEqual([]);
});
