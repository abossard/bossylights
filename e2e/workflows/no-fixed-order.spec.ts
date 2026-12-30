// NO-FIXED-ORDER (owner, 2026-12-29): there is no fixed flow for a start with an empty show. One person builds the page, the cue stacks and the groups with no light. Another one tries a controller and a lamp on the table.
// A third one plans a patch with no device. Each part must be complete with nothing else in the show, and each part that comes later works at once with what is there.
// Each test starts with an empty show, at another part, and goes through the parts in 1 piece of work. The operator uses the mouse. What the UI cannot do yet goes to the engine with `send`, and a comment names it.
import type { Locator, Page } from "@playwright/test";
import { copyFileSync } from "node:fs";
import { connect, query, request, send } from "../api";
import { lowerKey, padAt, rightKey } from "../controller";
import type { DdpDevice } from "../ddp";
import { litOf, type Lit } from "../delta";
import { expect, test, type Clock } from "../engine";
import { barOf, cellOf, LAYOUTS, programmerOf, pressUndo, showAttribute, showFader, toggle, toolsOf, useLayout } from "../layout";
import { afterEngine, afterFrames, afterRequests } from "../settled";

test.use({ show: async ({}, use, testInfo) => use(testInfo.outputPath("new.bossylights")) });

/** In this time each output sends a frame of the last change. */
const NEXT_FRAMES_MS = 40;
/** The hold time of the first cue of the cue stack Intro, in seconds. */
const HOLD_S = 2;
/** A lamp with 4 channels: red, green, blue and white. */
const LAMP = { maker: "Contest", model: "SFX-HO150QC", mode: "4 Channel" };
/** A moving head with the coarse and the fine byte of Pan. */
const HEAD = { maker: "Martin", model: "Rush MH5 Profile", mode: "Mode 1" };

async function open(page: Page, engine: string) {
  await page.goto(`/?engine=ws://${engine}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");
}

/** Each layout shows, and no part says that something is wrong. */
async function expectNothingWrong(page: Page) {
  for (const layout of LAYOUTS) {
    await useLayout(page, layout);
    await expect(page.getByRole("alert"), `${layout} with this show`).toHaveCount(0);
  }
}

/** The last frame of `device`, from address 1 of universe `first` on: each channel that is not 0. */
async function expectFrame(device: DdpDevice, clock: Clock, frames: { log: string }, lit: Lit, why: string, first = 1) {
  await clock.advance(NEXT_FRAMES_MS);
  await afterFrames(frames.log, () => litOf(first, device.last()?.channels ?? []), why).toEqual(lit);
}

/** Drags the fader `name` of the programmer to its end at the top, for example 100% or 540 degrees. */
async function drag(page: Page, name: string) {
  await showFader(page, name);
  const fader = programmerOf(page).getByRole("slider", { name, exact: true });
  await fader.scrollIntoViewIfNeeded();
  const { x, y, width, height } = (await fader.boundingBox())!;
  const [now, most] = [Number(await fader.getAttribute("aria-valuenow")), (await fader.getAttribute("aria-valuemax"))!];
  await page.mouse.move(x + width / 2, y + 4 + (height - 8) * (1 - now / Number(most)));
  await page.mouse.down();
  await page.mouse.move(x + width / 2, y - 20, { steps: 4 });
  await page.mouse.up();
  await expect(fader).toHaveAttribute("aria-valuenow", most);
}

/** The button of the group or the fixture `name` in the programmer. */
const buttonOf = (page: Page, row: "Groups" | "Fixtures", name: string) => programmerOf(page).getByRole("group", { name: row, exact: true }).getByRole("button", { name, exact: true });

async function select(page: Page, row: "Groups" | "Fixtures", name: string) {
  await useLayout(page, "Programmer");
  await toggle(buttonOf(page, row, name), true);
}

/** Makes the fixture `fixture` the only member of the group `group`. */
async function putInGroup(page: Page, fixture: string, group: string) {
  await select(page, "Fixtures", fixture);
  const programmer = programmerOf(page);
  await programmer.getByLabel("Group name", { exact: true }).fill(group);
  await programmer.getByRole("button", { name: new RegExp(`^(Store group$|Replace ${group}\\b)`) }).click();
  await toggle(buttonOf(page, "Fixtures", fixture), false);
}

/** A copy of the show file with the last change of `engine`. */
async function copyOf(show: string, engine: string) {
  expect(await request(engine, "RetrySave")).toBe("Accepted");
  copyFileSync(show, `${show}.copy.bossylights`);
  return `${show}.copy.bossylights`;
}

const patchOf = (page: Page) => page.getByRole("region", { name: "Patch", exact: true });

/** Fills each field of the Patch with its text. */
async function fill(patch: Locator, fields: Record<string, string | number>) {
  for (const [name, text] of Object.entries(fields)) await patch.getByLabel(name, { exact: true }).fill(String(text));
}

/** Adds `quantity` lamps with the name `name` from `universe`/`address` on. */
async function addLamps(page: Page, name: string, quantity: number, universe: number, address: number, type = LAMP) {
  await useLayout(page, "Patch");
  const patch = patchOf(page);
  await fill(patch, { "Fixture type": type.model });
  await patch.getByRole("option", { name: `${type.maker} ${type.model}`, exact: true }).click();
  await patch.getByRole("radio", { name: type.mode, exact: false }).click();
  await fill(patch, { Name: name, Quantity: quantity, Universe: universe, Address: address });
  await patch.getByRole("button", { name: "Add fixture", exact: true }).click();
}

/** The operator adds a DDP output to `device` on `count` universes from `first` on. */
async function addOutput(page: Page, device: DdpDevice, first: number, count: number) {
  await useLayout(page, "Outputs");
  const fields = page.getByRole("button", { name: "Add output" }).locator("..");
  await fields.getByRole("radio", { name: `DDP ${device.address}`, exact: true }).click();
  await fields.getByLabel("First universe", { exact: true }).fill(String(first));
  await fields.getByLabel("Number of universes", { exact: true }).fill(String(count));
  await fields.getByRole("button", { name: "Add output" }).click();
  await expect(lineOf(page, device)).toHaveCount(1);
}

const lineOf = (page: Page, device: DdpDevice) => page.getByTestId("outputs").getByRole("listitem").filter({ hasText: `DDP to ${device.address}` });

test("The operator prepares a show at home with no lamp: groups, light, a position, palettes, cue stacks and cues on the page, which plays. Then he patches 2 lamps and a head and puts each one into a group: the cues give their light to them at once, also in a desk that opens the show again", { tag: ["@NO-FIXED-ORDER"] }, async ({ page, engine, network, clock, frames, reopen, show }) => {
  await open(page, engine);
  await expectNothingWrong(page);

  // 3 groups with no fixture. The UI has no control for a group with no fixture yet.
  for (const name of ["Front", "Movers", "Heads"]) expect(await send(engine, { SetGroup: { name, members: [] } })).toBe("Accepted");

  // The group Front gets intensity and red. Record makes Cue stack 1, which plays.
  await select(page, "Groups", "Front");
  await drag(page, "Intensity");
  await drag(page, "Red");
  const programmer = programmerOf(page);
  await programmer.getByRole("button", { name: "Record", exact: true }).click();

  // The group Movers gets the intensity from its fader and the red from a palette, which the next test stores in the UI. Record makes Cue stack 2.
  expect(await send(engine, { SetColourPalette: { name: "Red", red: 65535, green: 0, blue: 0 } })).toBe("Accepted");
  await select(page, "Groups", "Movers");
  await drag(page, "Intensity");
  await showAttribute(page, "Palettes");
  await programmer.getByRole("group", { name: "Colour palettes", exact: true }).getByRole("button", { name: "Red", exact: true }).click();
  await programmer.getByRole("button", { name: "Record", exact: true }).click();

  // The group Heads gets a position, which goes into a palette. The programmer lets go of it, and takes it back from the palette. Record makes Cue stack 3.
  await select(page, "Groups", "Heads");
  await drag(page, "Pan");
  await showAttribute(page, "Palettes");
  await programmer.getByLabel("Palette name", { exact: true }).fill("Side");
  await programmer.getByRole("button", { name: "Store position palette", exact: true }).click();
  const side = programmer.getByRole("group", { name: "Position palettes", exact: true }).getByRole("button", { name: "Side", exact: true });
  await expect(side).toHaveCount(1);
  await barOf(page).getByRole("button", { name: "Release", exact: true }).click();
  await side.click();
  await programmer.getByRole("button", { name: "Record", exact: true }).click();

  // The cue stacks play on the page. A press stops Cue stack 2 and starts it again.
  await useLayout(page, "Show");
  const stackAt = (column: number) => cellOf(page, column, 1).getByRole("button", { name: `Cue stack ${column}`, exact: false });
  for (const column of [1, 2, 3]) await expect(stackAt(column).first()).toHaveAttribute("aria-pressed", "true");
  await toggle(stackAt(2).first(), false);
  await toggle(stackAt(2).first(), true);

  // A cue stack with no light: an idea with 2 cues and a time. The UI has no control for it yet.
  expect(await send(engine, { AddStack: { page: 1, cell: [3, 2], name: "Intro" } })).toBe("Accepted");
  expect(await send(engine, { SetHold: { stack: 4, cue: 1, seconds: HOLD_S } })).toBe("Accepted");
  expect(await send(engine, { AddCue: { stack: 4, cue: 1 } })).toBe("Accepted");
  const intro = cellOf(page, 3, 2).getByRole("button", { name: /^Intro\b/ }).first();
  await toggle(intro, true);
  await clock.advance(HOLD_S * 1000 + NEXT_FRAMES_MS);
  await toggle(intro, false);
  await expectNothingWrong(page);

  // The lamps come: 2 at 1/1 and 1/5, a head at 1/101, and an output. No lamp is in a group, so the device gets no light.
  await addLamps(page, "Par", 2, 1, 1);
  await addLamps(page, "Head", 1, 1, 101, HEAD);
  await expect(patchOf(page).getByRole("listitem").filter({ hasText: /^\d+: / })).toHaveCount(3);
  const [front, mover] = (await query(engine)).patch.map(({ name }) => name);
  const device = await network.plug("Strip");
  await addOutput(page, device, 1, 1);
  await expectFrame(device, clock, frames, {}, "no lamp is in a group");

  // Each lamp gets the light of its group at once, and only its own. Pan of the head is on 1/112 and 1/113, and 540 degrees is its end.
  await putInGroup(page, front, "Front");
  await expectFrame(device, clock, frames, { "1/1": 255 }, "Cue stack 1 gives its red to the lamp in Front");
  await putInGroup(page, "Head", "Heads");
  const WITH_HEAD = { "1/1": 255, "1/112": 255, "1/113": 255 };
  await expectFrame(device, clock, frames, WITH_HEAD, "Cue stack 3 turns the head to the position of the palette");
  await putInGroup(page, mover, "Movers");
  const ALL = { ...WITH_HEAD, "1/5": 255 };
  await expectFrame(device, clock, frames, ALL, "Cue stack 2 gives its red to the lamp in Movers");
  await useLayout(page, "Show");
  await toggle(stackAt(2).first(), false);
  await expectFrame(device, clock, frames, WITH_HEAD, "Cue stack 2 stops");
  await toggle(stackAt(2).first(), true);
  await expectFrame(device, clock, frames, ALL, "Cue stack 2 starts");

  // Undo takes a lamp out of its group, and the light goes with it.
  await pressUndo(page);
  await expectFrame(device, clock, frames, WITH_HEAD, "Undo of the group Movers");
  await putInGroup(page, mover, "Movers");
  await expectFrame(device, clock, frames, ALL, "the lamp is in Movers again");

  // A desk that opens the show later has the page, the groups and the light.
  const again = await reopen(await copyOf(show, engine));
  await open(page, again.engine);
  await useLayout(page, "Show");
  await expect(cellOf(page, 3, 2).getByRole("button", { name: /^Intro\b/ }).first()).toHaveAttribute("aria-pressed", "false");
  await toggle(stackAt(2).first(), true);
  await expectFrame(device, again.clock, frames, { "1/5": 255 }, "Cue stack 2 in the desk that opened the show");
});

test("The operator gives a group with no lamp a colour, and stores it as a colour palette", { tag: ["@NO-FIXED-ORDER"] }, async ({ page, engine }) => {
  await open(page, engine);
  expect(await send(engine, { SetGroup: { name: "Front", members: [] } })).toBe("Accepted");
  await select(page, "Groups", "Front");
  await drag(page, "Red");
  await showAttribute(page, "Palettes");
  const programmer = programmerOf(page);
  await programmer.getByLabel("Palette name", { exact: true }).fill("Front red");
  const store = programmer.getByRole("button", { name: /^Store colour palette/ });
  await expect(store, "the programmer holds the red of Front").not.toHaveAttribute("aria-disabled", "true");
  await store.click();
  await afterEngine(async () => (await query(engine)).palettes.map(({ name }) => name), "after the colours of a new show").toEqual(["Red", "Orange", "Amber", "Warm white", "White", "Cyan", "Blue", "Violet", "Magenta", "Green", "Front red"]);
  expect((await query(engine)).palettes.at(-1)).toMatchObject({ colour: { red: 65535, green: 0, blue: 0 } });
});

test("The operator tries a new controller, a DDP device and a lamp with nothing in the show: each message of the controller comes, Learn gives its keys Blackout, a layout and an empty cell, and a test of the output finds the lamp. Then he patches it there, and the key of the cell plays the cue stack that he records", { tag: ["@NO-FIXED-ORDER"] }, async ({ page, engine, network, clock, frames, midi }) => {
  await open(page, engine);
  const controller = await midi.plug();

  // The live messages of the controller. No part of the UI shows them yet.
  type Message = { message: number[]; control: string | null; commands: unknown[] };
  const messages: Message[] = [];
  const live = new WebSocket(`ws://${engine}/controller`);
  live.onmessage = ({ data }) => {
    const line = JSON.parse(String(data)) as { MidiIn?: Message };
    if (line.MidiIn) messages.push(line.MidiIn);
  };
  await new Promise((opened) => (live.onopen = opened));
  /** The operator does `act` on the controller: its messages come with the control that sent them, also when they do nothing. */
  const expectMessages = async (act: () => void, expected: Array<Partial<Message>>, why: string) => {
    const before = messages.length;
    act();
    await afterRequests(async () => {
      await clock.advance(NEXT_FRAMES_MS);
      return messages.slice(before);
    }, why).toEqual(expected.map((each) => expect.objectContaining(each)));
  };
  await expectMessages(() => controller.tap(rightKey(2)), [{ message: [0x90, rightKey(2), 127], control: "Right 2", commands: [] }, { control: "Right 2", commands: [] }], "a key with no function");
  await expectMessages(() => controller.press(padAt(3, 2)), [{ message: [0x90, padAt(3, 2), 127], commands: [] }], "a pad with nothing in its cell");
  await expectMessages(() => controller.move(9, 64), [{ message: [0xb0, 0x38, 64], control: "Fader 9", commands: [] }], "a fader with no function");
  await expectMessages(() => controller.send(0xb0, 0x02, 64), [{ message: [0xb0, 0x02, 64], control: null, commands: [] }], "a message that no control of the profile sends");

  /** The operator presses a key, and the engine has the message of its press and of its release. */
  const tapHeard = async (key: number) => {
    const heard = messages.length + 2;
    const arrived = new Promise<void>((done) => live.addEventListener("message", () => messages.length >= heard && done()));
    controller.tap(key);
    await arrived;
  };
  // Learn with an empty show: Blackout and the layout Patch. Each key works at once.
  const learn = toolsOf(page).getByRole("button", { name: "Learn", exact: true });
  const blackout = barOf(page).getByRole("button", { name: /^Blackout/ });
  const patchLayout = barOf(page).getByRole("button", { name: "Patch", exact: true });
  const status = page.getByRole("region", { name: "Learn", exact: true }).getByRole("status");
  await toggle(learn, true);
  for (const [button, key, name] of [[blackout, lowerKey(1), "Blackout"], [patchLayout, lowerKey(2), "Patch"]] as const) {
    const learned = (await query(engine)).mappings.length;
    await button.click();
    await expect(status).toContainText(new RegExp(`on the MIDI controller for .*${name}`));
    await tapHeard(key);
    await afterRequests(async () => (await query(engine)).mappings.length, "the key has its function").toBe(learned + 1);
  }
  await toggle(learn, false);
  controller.tap(lowerKey(2));
  await expect(patchLayout).toHaveAttribute("aria-pressed", "true");
  // The function Cell, for the empty cell 2 1. Learn in the UI has no empty cell yet.
  const desk = await connect(engine);
  expect(await desk.request({ Learn: { action: { Cell: { page: 1, cell: [2, 1] } } } })).toBe("Accepted");
  await tapHeard(lowerKey(3));
  await afterRequests(async () => (await query(engine)).mappings.map(({ action }) => action), "the key has the empty cell").toContainEqual({ Cell: { page: 1, cell: [2, 1] } });
  desk.close();

  // An output with no universe, and a test of its channels. The UI has no control for both yet.
  const device = await network.plug("Lamp");
  expect(await send(engine, { AddOutput: { kind: { Ddp: { address: device.address, color: "Rgbw" } }, universes: [] } })).toBe("Accepted");
  await useLayout(page, "Outputs");
  await expect(lineOf(page, device)).toHaveCount(1);
  await expectFrame(device, clock, frames, {}, "an output with no universe sends 0");
  const testing = async (channels: Array<[number, number]>, value: number) => expect(await send(engine, { TestChannels: { output: 1, channels, value } })).toBe("Accepted");
  await testing([[1, 512]], 255);
  await expectFrame(device, clock, frames, Object.fromEntries(Array.from({ length: 512 }, (_, at) => [`1/${at + 1}`, 255])), "all channels at full");
  await testing([[1, 512]], 0);
  await testing([[101, 101]], 255);
  await testing([[103, 103]], 128);
  const FOUND = { "1/101": 255, "1/103": 128 };
  await expectFrame(device, clock, frames, FOUND, "2 channels of the lamp");
  controller.tap(lowerKey(1));
  await expect(blackout).toHaveAccessibleName("Blackout on");
  await expectFrame(device, clock, frames, {}, "Blackout from the new key");
  controller.tap(lowerKey(1));
  await expectFrame(device, clock, frames, FOUND, "Blackout is off, and the test goes on");
  expect(await send(engine, { TestChannels: { output: 1, channels: [[513, 513]], value: 1 } })).toEqual({ Refused: { reason: "NoSuchAddress" } });
  expect(await send(engine, { EndTest: { output: 1 } })).toBe("Accepted");
  await expectFrame(device, clock, frames, {}, "the test ends");
  await testing([[5, 5]], 9);
  await expectFrame(device, clock, frames, { "1/5": 9 }, "a new test starts with 0 on each other channel");
  expect(await send(engine, "ReleaseAll")).toBe("Accepted");
  await expectFrame(device, clock, frames, {}, "Release all ends the test");

  // He knows the address now: he patches the lamp at 1/101. The output gets universe 1.
  await addLamps(page, "New lamp", 1, 1, 101);
  expect(await send(engine, { SetOutput: { output: 1, kind: { Ddp: { address: device.address, color: "Rgbw" } }, universes: [1], rate: null } })).toBe("Accepted");
  const [red, blue] = [{ "1/101": 255 }, { "1/103": 255 }];
  for (const [colour, lit] of [["Red", red], ["Blue", blue]] as const) {
    await select(page, "Fixtures", "New lamp");
    await drag(page, "Intensity");
    await drag(page, colour);
    await expectFrame(device, clock, frames, lit, `the lamp in ${colour}`);
    await programmerOf(page).getByRole("button", { name: "Record", exact: true }).click();
    await expectFrame(device, clock, frames, lit, `the cue stack in ${colour}`);
  }

  // Cue stack 2 is in the cell that the key 3 had while it was empty: the key stops it, and Cue stack 1 gives its red. The next press starts it again.
  // The layout Programmer has the keys of the controller for itself, so he shows the page first.
  await useLayout(page, "Show");
  controller.tap(lowerKey(3));
  await expectFrame(device, clock, frames, red, "the key stops the cue stack of its cell");
  controller.tap(lowerKey(3));
  await expectFrame(device, clock, frames, blue, "the key starts the cue stack of its cell");
  live.close();
});

test("The operator plans a rig at a table with no device: lamps, a pixel panel over 2 universes, moves, a wiring and a group, and the desk says that nothing is wrong. Then a desk opens the plan, and an output with 2 universes that are not beside each other gives the light", { tag: ["@NO-FIXED-ORDER"] }, async ({ page, engine, network, frames, reopen, show }) => {
  await open(page, engine);

  // 4 lamps with 1 press, and a panel of 20 by 10 pixels from 2/1 on. No output is there.
  await addLamps(page, "Par", 4, 1, 1);
  const patch = patchOf(page);
  await fill(patch, { Name: "Wall", Quantity: 1, Universe: 2, Address: 1, Columns: 20, Rows: 10 });
  await patch.getByRole("button", { name: "Add pixel panel", exact: true }).click();
  const list = patch.getByRole("listitem").filter({ hasText: /^\d+: / });
  await expect(list).toHaveCount(5);
  await expect(patch.getByRole("alert")).toHaveCount(0);

  // The operator moves the second lamp to 1/100, and removes the third one with 2 presses. Undo gives it back.
  const places = async () => (await query(engine)).patch.map(({ universe, address }) => `${universe}/${address}`);
  await fill(patch, { Universe: 1 });
  const at = (address: number) => patch.getByRole("grid", { name: "Universe 1", exact: true }).getByRole("gridcell", { name: `1/${address}`, exact: true });
  await at(5).click();
  await patch.getByLabel("Address", { exact: true }).fill("100");
  await patch.getByRole("button", { name: "Move fixture", exact: true }).click();
  await afterEngine(places).toEqual(["1/1", "1/100", "1/9", "1/13", "2/1"]);
  await at(9).click();
  await patch.getByRole("button", { name: "Remove fixture", exact: true }).click();
  await patch.getByRole("button", { name: /^Press again to remove/ }).click();
  await afterEngine(places).toEqual(["1/1", "1/100", "1/13", "2/1"]);
  await pressUndo(page);
  await afterEngine(places).toEqual(["1/1", "1/100", "1/9", "1/13", "2/1"]);

  // All 4 lamps go in line from 1/201 with 1 change, in the order of their addresses, and the panel gets the wiring of the real one. The UI has no control for both yet.
  const numbers = (await query(engine)).patch.map(({ fixture }) => fixture);
  expect(await send(engine, { Move: { fixtures: numbers.slice(0, 4), at: { universe: 1, address: 201 }, in_line: true } })).toBe("Accepted");
  await afterEngine(places).toEqual(["1/201", "1/213", "1/205", "1/209", "2/1"]);
  const wiring = { corner: "BottomLeft", wire: "Snake", along: "Rows", split: "FullPixels" } as const;
  expect(await send(engine, { ChangePanel: { fixtures: [numbers[4]], panel: { columns: 20, rows: 10, color: "Grb", wiring } } })).toBe("Accepted");
  const lamps = (await query(engine)).patch.slice(0, 4).map(({ name }) => name);
  await putInGroup(page, lamps[3], "Side");
  await expectNothingWrong(page);

  // The plan comes to the place of the show: another desk opens it, and the device gets the universes 1 and 3.
  const again = await reopen(await copyOf(show, engine));
  await open(page, again.engine);
  const device = await network.plug("Node");
  const toDevice = { output: 1, kind: { Ddp: { address: device.address, color: "Rgbw" as const } }, universes: [1, 3], rate: null };
  expect(await send(again.engine, { SetOutput: toDevice })).toBe("Accepted");
  await expectFrame(device, again.clock, frames, {}, "the plan with no light");
  await select(page, "Groups", "Side");
  await drag(page, "Intensity");
  await drag(page, "Red");
  const SIDE = { "1/209": 255 };
  await expectFrame(device, again.clock, frames, SIDE, "the lamp of the group Side in red");

  // Universe 2 has 170 whole pixels, so 30 pixels are in universe 3, with green first. Universe 3 starts at byte 513 of the stream, so `litOf` counts it as universe 2.
  await select(page, "Fixtures", "Wall");
  await drag(page, "Intensity");
  await drag(page, "Red");
  const WALL = { ...SIDE, ...Object.fromEntries(Array.from({ length: 30 }, (_, pixel) => [`2/${3 * pixel + 2}`, 255])) };
  await expectFrame(device, again.clock, frames, WALL, "the last 30 pixels of the panel in red");

  // The output goes while the lamps use it, and the plan stays. Undo gives the output and its light back.
  await useLayout(page, "Outputs");
  await lineOf(page, device).getByRole("button", { name: "Remove output", exact: true }).click();
  await lineOf(page, device).getByRole("button", { name: /^Press again to remove/ }).click();
  await expect(lineOf(page, device)).toHaveCount(0);
  await expectFrame(device, again.clock, frames, {}, "the last frame of the output is dark");
  expect((await query(again.engine)).patch).toHaveLength(5);
  await expectNothingWrong(page);
  await useLayout(page, "Outputs");
  await pressUndo(page);
  await expect(lineOf(page, device)).toHaveCount(1);
  await expectFrame(device, again.clock, frames, WALL, "Undo gives the output back");
});
