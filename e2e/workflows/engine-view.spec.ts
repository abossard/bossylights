import type { Locator, Page, TestInfo } from "@playwright/test";
import { EventEmitter } from "node:events";
import { appendFileSync, existsSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { connect, lateBy, query, request, send } from "../api";
import { CLICK_GAP_MS, clickTrack, giveSamples, listInputs, UNEVEN, unevenClicks } from "../click-track";
import { type Collector, openCollector } from "../collector";
import { type Controller, LEDS, type Midi, padAt } from "../controller";
import { addFxOf, execute, faderTo, inOptions, playAgain, stack, toggle } from "../cue-stacks";
import { AT_REST, cue, DDP_OUTPUT, DMX_LIGHTS, drawn, light, LIGHTS, lit, openDesk, placesOf, plugAgain, RED_LINE, slow, type Span, stackOf, test, USB_GONE, USB_OUTPUT, UV_WASH, WASH_ONLY } from "../devices";
import { type Clock, expect } from "../engine";
import type { Frame } from "../frames";
import { averagesOf, barOf, boxOf, checkLayout, expectStill, programmerOf, showFader, useLayout } from "../layout";
import { gotSteps, inOrder, type Logged, logged, type LogLine, logsIn, linesOf, onlyLog, pressesOf, stepsOf, us } from "../session-log";
import { afterEmitted, afterFile, afterFolder, afterFrames, afterPicture, settled } from "../settled";
import { giveOs2l } from "../virtualdj";
import type { Widget } from "../widget";

// ENGINE-VIEW (decisions/engine-view.md): the layout Engine says if all parts of the engine run as usual, what the show needs, and for each fault its cause and the lights that it reaches.
// `GET /engine/projection` gives the same data to a test. The faults are real faults of the fake devices and of the engine, in virtual time.
// The garage rig has 2 outputs. Output 1 is a DDP device with the 4 LED Matrix lines, universes 2 to 5. Output 2 is a DMX USB Pro with the other 5 fixtures, universe 1.
// Cue stack 1 holds the UV wash at full: 255 at 1/27. The programmer holds LED Matrix line 2 in red. The Mover has 5 at 1/21 at rest.

/** A part of the engine or of the show: its kind and its number. The number of an output, and the number of a fixture for a light. */
type Part = { kind: string; number: number };

/** What `GET /engine/projection` answers, as far as these tests read it. */
type Projection = {
  as_of: number;
  /** The records that this question read, and how often it compared a part with a rule. */
  read: { records: number; steps: number };
  /** The records that the engine lost in a full ring, since its start. */
  lost: number;
  errors: Array<{ line: number; why: string }>;
  needs: Array<{ part: Part; need: "needed" | "optional"; connected: boolean }>;
  incidents: Array<{ cause: Part[]; says: string; open: boolean; reaches: "light" | "show" | "desk"; findings: Array<{ part: Part; rule: string }> }>;
  /** The last presses, the newest first: when each one came to the engine and from which input, the part that it changes, and the time of each step of its way, in ms. `output` is null while an output has not taken it. */
  presses: Array<{ at: number; from: Part | null; play: Part | null; read: number; wait: number; frame: number; output: { part: Part; after: number } | null }>;
  /** The values of a picked part. */
  readings: Array<{ measure: string; values: number[][] }>;
};

/** An incident in short: each part with a finding has its place in `parts`, in the order of the names. */
type Incident = { cause: string[]; says: string; reaches: string; parts: string[] };

const nameOf = ({ kind, number }: Part) => (["output", "light", "cuestack"].includes(kind) ? `${kind} ${number}` : kind);

/** The projection of now, or of the engine time `at`: the `as_of` of an answer from before. */
async function projection(engine: string, at?: number): Promise<Projection> {
  const answer = await fetch(`http://${engine}/engine/projection${at === undefined ? "" : `?at=${at}`}`);
  expect(answer.status, "GET /engine/projection answers 200").toBe(200);
  return (await answer.json()) as Projection;
}
/** The question of a desk window, which can have the picked part `part`. */
const askWith = async (engine: string, part?: { kind: "output"; number: number }) => ((await request(engine, { Engine: { part, text: false } })) as unknown as { Engine: Projection }).Engine;

const incidentsIn = ({ incidents }: Projection) =>
  incidents.map(({ cause, says, open, reaches, findings }) => ({ cause: cause.map(nameOf), says, open, reaches, parts: [...new Set(findings.map(({ part }) => nameOf(part)))].sort() }));
const incidentsOf = async (engine: string) => incidentsIn(await projection(engine));

const partsOf = (others: string[], lights: string[]) => [...others, ...lights.map((name) => `light ${LIGHTS.indexOf(name) + 1}`)].sort();
const keep = (lights: string[]) => `${lights.slice(0, -1).join(", ")} and ${lights.at(-1)} get no DMX. The fixtures hold the last values that they received.`;

const SPAN_MS = 2000;
const STEP_MS = 10_000;
/** Longer than 2 frame periods of the DMX USB Pro, so that each output misses frames. */
const LATE_MS = 50;
/** The time between two tries of the page to connect again (`ui/src/engine.ts`). */
const RETRY_MS = 1000;

/** The Mover at the pan 400°, with an intensity from 0 to 255 on its 2 dimmers, beside the UV wash. */
const moverAt = (value: number) => [[1, 189], [2, 160], [6, value], [14, value], ...UV_WASH];

type Own = { address: string; end: () => Promise<void>; startAgain: () => Promise<void> };
type Desk = { page: Page; engine: string; clock: Clock; own: Own; show: string; adapters: string; midi: Midi; usb: Widget; frames: () => Frame[];
  /** What `open` and `ready` of a fault give to its later steps. `sound` is the engine time at which the sound or the beats of VirtualDJ started. */
  controller?: Controller; window?: Awaited<ReturnType<typeof slowWindow>>; sound?: number;
  /** The engine time of the presses while the cable was out, the newest first, and how many frames the DMX USB Pro got before them. */
  late?: { presses: number[]; frames: number } };

/** The operator presses the layout button Engine in the bar. */
async function openEngine(page: Page) {
  const button = barOf(page).getByRole("button", { name: "Engine", exact: true });
  await expect(button, "the bar has the layout Engine").toHaveCount(1);
  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", "true");
  await checkLayout(page, "Engine");
}

/** The view Engine shows. */
async function showEngine(page: Page) {
  await openEngine(page);
  const view = page.getByRole("region", { name: "Engine", exact: true });
  const findings = view.getByRole("complementary", { name: "Findings", exact: true });
  return {
    view,
    findings,
    /** The picture: a button for each part, and a path for each line that shows, with the names of its 2 parts in `data-from` and `data-to`. A line that a finding marks also has `data-level`, and a line on the way of the last press has `data-way`. */
    graph: view.getByRole("group", { name: "Graph", exact: true }),
    /** One button of the view: a view of the picture, a tab below it, or a control of the timeline. */
    button: (name: string) => view.getByRole("button", { name, exact: true }),
    /** The text of the rules and the views, in the tab Rules. */
    rules: view.getByRole("textbox", { name: "Rules and views", exact: true }),
    /** The timeline. */
    time: view.getByRole("slider", { name: "Time", exact: true }),
    cards: findings.getByRole("button"),
    /** The title line: one sentence for the worst incident of now. */
    expectTitle: (title: string) => expect(view.getByRole("heading", { name: title, exact: true })).toHaveCount(1),
    expectNeeds: (needs: Needs) =>
      expect(view.getByRole("list", { name: "Needs of the show", exact: true }).getByRole("listitem")).toHaveText(needs.map(([name, need, connected]) => new RegExp(`^${name}\\W*${need}${connected ? "" : "\\W*not connected"}$`))),
  };
}

/** A line of the picture, from one part to another, by their names. */
type Line = [from: string, to: string];
type Shown = Awaited<ReturnType<typeof showEngine>>;

/** The picture has each line of `lines` and no other one. With `level`, these are the lines that a finding marks. With "way", these are the lines on the way of the last press. */
async function expectLines(graph: Locator, lines: Line[], level?: "light" | "show" | "desk" | "way") {
  const [all, marked] = level === undefined ? ["[data-from]", ""] : level === "way" ? ["[data-way]", "[data-way]"] : ["[data-level]", `[data-level="${level}"]`];
  await expect(graph.locator(`path${all}`)).toHaveCount(lines.length);
  for (const [from, to] of lines) await expect(graph.locator(`path[data-from="${from}"][data-to="${to}"]${marked}`), `the line from ${from} to ${to}`).toHaveCount(1);
}

/** The operator presses the tab `name`: a view of the picture, or a tab below it. */
async function choose({ view, button }: Shown, name: string) {
  await expect(button(name), `the view Engine has the tab ${name}`).toHaveCount(1);
  await button(name).click();
  await expect(button(name)).toHaveAttribute("aria-pressed", "true");
  await checkLayout(view.page(), `Engine, ${name}`);
}

/** For each light that a part controls: the parts that have its intensity, its colour and its position. */
type Held = Record<string, [intensity: string[], colour: string[], position: string[]]>;
/** The programmer holds LED Matrix line 2 in red in each test, and Cue stack 1 holds the UV wash until the programmer takes it. */
const PROGRAMMED: Held = { "LED Matrix line 2": [[], ["Programmer"], []] };
const AT_START: Held = { ...PROGRAMMED, "UV wash": [["Cue stack 1"], [], []] };

/** The view Control has a line from each part that plays to each light that it controls, and no other line. The list names the parts for the intensity, the colour and the position of each light, and "nobody" for a light that no part controls. */
async function expectControl(shown: Shown, held: Held) {
  const { view, graph } = shown;
  await choose(shown, "Control");
  await expectLines(graph, Object.entries(held).flatMap(([light, parts]) => [...new Set(parts.flat())].map((part): Line => [part, light])));
  const list = view.getByRole("region", { name: "Who has control", exact: true });
  await expect(list.getByRole("columnheader")).toHaveText(["Light", "Intensity", "Colour", "Position"]);
  for (const light of LIGHTS) {
    const cells = list.getByRole("row").filter({ has: view.page().getByRole("rowheader", { name: light, exact: true }) }).getByRole("cell");
    await expect(cells, `the parts that control ${light}`).toHaveText(held[light]?.map((parts) => parts.join(" / ")) ?? ["nobody"]);
  }
}

/** The button of LED Matrix line 2 in the picture shows its red light, and the button of LED Matrix line 1 shows no light. */
async function expectLight({ view, graph }: Shown) {
  const lights = [2, 1].map((line) => graph.getByRole("button", { name: new RegExp(`^LED Matrix line ${line}`) }).locator("[data-kind]"));
  for (const light of lights) await expect(light, "the button of a fixture shows its light").toHaveCount(1);
  const [red, dark] = await averagesOf(view.page(), lights);
  expect(red[0] - Math.max(red[1], red[2]), `LED Matrix line 2 is red: ${red}`).toBeGreaterThan(100);
  expect(Math.max(...dark), `LED Matrix line 1 is dark: ${dark}`).toBeLessThan(60);
}

/** The pointer goes over the row of the DMX USB Pro in the timeline: a readout names the part, its finding at that time and the time. For a picked part it also has the value of that time and the usual one. The view stays at the time of now. */
async function expectReadout({ view, time, button }: Shown) {
  const name = "DMX USB Pro";
  const at = "\\d\\d:\\d\\d:\\d\\d\\.\\d";
  const readout = view.getByRole("tooltip");
  const part = time.getByText(name, { exact: true });
  const bar = time.locator("i[data-cause]");
  const over = async (at: "the finding" | "before it") => {
    await bar.scrollIntoViewIfNeeded();
    const { x, y, width, height } = await boxOf(bar);
    // 10 px are about 1 s of the 2 minutes: the DMX USB Pro still got its frames.
    await view.page().mouse.move(at === "the finding" ? x + width / 2 : x - 10, y + height / 2);
  };
  await expect(readout, "no readout without the pointer").toHaveCount(0);
  await over("the finding");
  await expect(readout).toHaveText(new RegExp(`^${name}: not connected\\s*${at}`));
  await over("before it");
  await expect(readout).toHaveText(new RegExp(`^${name}\\s*${at}`));
  await part.click();
  await expect(view.getByRole("region", { name, exact: true })).toHaveCount(1);
  await over("before it");
  await expect(readout).toHaveText(new RegExp(`^${name}\\s*${at}\\s*Late ${TIME}, usual ${TIME}$`));
  await part.click();
  await expect(view.getByRole("region", { name, exact: true })).toHaveCount(0);
  await expect(readout, "the names of the rows have no readout").toHaveCount(0);
  await expect(button("Live")).toHaveAttribute("aria-pressed", "true");
}

/** The way of a press of the page that starts Cue stack 1: from the part that gives the press to the light. */
const WAY = ["Desk window", "Presses", "Cue stack 1", "Engine frame", "DMX USB Pro", "UV wash"];
/** The way of a press of the page that ends Cue stack 1: it has no light after that. */
const END_WAY = WAY.slice(0, -1);

/** The picture of the view Delay marks each part on the `way` of the last press (`data-role` is "way"), with the time of its step, and each line between them. The other parts are dim. While the part `waits` has not taken the press, its `data-role` is "waits", and the way ends there. */
async function expectWay({ graph }: Shown, way: string[], waits?: string) {
  const part = (name: string) => graph.getByRole("button", { name: new RegExp(`^${name}\\b`) });
  const styleOf = (name: string, property: "color" | "background-color") => part(name).locator("b").evaluate((text, property) => getComputedStyle(property === "color" ? text : text.closest("button")!).getPropertyValue(property), property);
  const passed = waits === undefined ? way : way.slice(0, way.indexOf(waits));
  const reached = waits === undefined ? way : [...passed, waits];
  await expect(graph.locator('button[data-role="way"]'), "the parts that the press passed").toHaveText(passed.map((name, at) => new RegExp(at === 0 ? `^${name}\\s*press$` : `^${name}\\s*\\+${TIME}$`)));
  await expect(graph.locator('button[data-role="waits"]'), "the part that the press waits for").toHaveText(waits === undefined ? [] : [new RegExp(`^${waits}\\s*still waits here$`)]);
  if (waits !== undefined) {
    await expect(part(way.at(-1)!)).toHaveText(/not there yet$/);
    expect(await styleOf(waits, "background-color"), "the part that the press waits for has its own colour").not.toBe(await styleOf("Presses", "background-color"));
  }
  await expectLines(graph, reached.slice(1).map((to, at): Line => [reached[at], to]), "way");
  expect(await styleOf("Ball", "color"), "a part that is not on the way is dim").not.toBe(await styleOf("Presses", "color"));
}

/** The view Delay lists the last presses, at most 9, the newest first, each with its time of day and its way to the light. `pressed` has the newest ones. `sent` is the engine time of the first frame of the DMX USB Pro with the last press, and "waits" while there is none. `way` is the way of the last press. */
async function expectDelays(shown: Shown, engine: string, pressed: number[] = [], sent?: number | "waits", way = WAY) {
  const { view } = shown;
  await choose(shown, "Delay");
  const { presses } = await projection(engine);
  expect(presses.length, "the last 9 presses at most").toBeLessThanOrEqual(9);
  const times = presses.map(({ at }) => at);
  expect(times, "the newest press is first").toEqual([...times].sort((a, b) => b - a));
  // A press has 1 row, with the release of its button (DELAY-ONE-ROW).
  for (const [n, at] of pressed.entries()) {
    const own = times.filter((time) => time >= Math.floor(at) && time < Math.floor(pressed[n - 1] ?? Infinity));
    expect(own, `the row of the press at ${at}`).toEqual([Math.floor(at)]);
  }
  const rows = view.getByRole("list", { name: "From the press to the light", exact: true }).getByRole("listitem");
  await expect(rows).toHaveText(presses.map(({ output }) => new RegExp(`^\\d\\d:\\d\\d:\\d\\d\\s*${output === null ? "waits" : TIME}$`)));
  const shows = (await rows.allInnerTexts()).map((row) => row.slice(0, 8));
  expect(shows, "the newest press is first").toEqual([...shows].sort().reverse());
  if (sent === "waits") expect(presses.map(({ output }) => output === null), "only the presses after the fault wait").toEqual(times.map((at) => at >= Math.floor(pressed.at(-1)!)));
  else if (sent !== undefined) {
    const [{ read, wait, frame, output }] = presses;
    const whole = sent - pressed[0];
    expect(output?.part, "the last output that took the press").toEqual({ kind: "output", number: USB_OUTPUT });
    expect(Math.abs(read + wait + frame + output!.after - whole), "the time from the press to its first frame").toBeLessThan(0.5);
    // The row also has the time of the DMX cable, which is less than 0.1 s, and it shows tenths of a second for a long time.
    const [, value, unit] = /([\d.]+) (m?s)$/.exec(await rows.first().innerText())!;
    expect(Math.abs(Number(value) * (unit === "s" ? 1000 : 1) - whole), `the row shows ${value} ${unit}`).toBeLessThanOrEqual(100);
  }
  if (sent !== undefined) await expectWay(shown, way, sent === "waits" ? "DMX USB Pro" : undefined);
  await choose(shown, "Signal");
}

/** The operator stops Cue stack 1 and starts it again while the DMX USB Pro is not there, each press 2 s after the last one. */
async function pressLate(desk: Desk) {
  const { page, clock, usb, frames } = desk;
  const presses: number[] = [];
  for (const on of [false, true]) {
    await clock.advance(SPAN_MS, USB_GONE);
    presses.unshift(await clock.now(USB_GONE));
    await toggle(page, 1, on);
  }
  await openEngine(page);
  await clock.advance(SPAN_MS, USB_GONE);
  desk.late = { presses, frames: frames().filter(({ device }) => device === usb.name).length };
}

/** The cable is out: the picture marks the lines from the output to its lights, a picked part names its neighbours, and there are 3 views. A press waits for the output. */
async function cablePicture(shown: Shown, desk: Desk, testInfo: TestInfo) {
  const { view, graph, button } = shown;
  const shot = async (name: string) => testInfo.attach(name, { body: await view.screenshot(), contentType: "image/png" });
  const marked = DMX_LIGHTS.map((light): Line => ["DMX USB Pro", light]);
  await expect(button("Signal")).toHaveAttribute("aria-pressed", "true");
  await expectLines(graph, marked, "light");
  await expectLight(shown);
  await shot("Signal");

  await graph.getByRole("button", { name: /^DMX USB Pro\b/ }).click();
  const part = view.getByRole("region", { name: "DMX USB Pro", exact: true });
  for (const text of ["Gets its data from", "Engine frame", "Gives its data to", "Mover, Haze, UV wash, Ball and Strobe", "needed: without it a light does not follow"]) await expect(part).toContainText(text);
  await expect(part.getByRole("columnheader", { name: "usual", exact: true })).toHaveCount(1);
  await part.getByRole("button", { name: "Close", exact: true }).click();
  await expect(part).toHaveCount(0);

  await expectControl(shown, AT_START);
  await shot("Control");
  await pressLate(desk);
  await choose(shown, "Delay");
  await shot("Delay");
  await expectDelays(shown, desk.engine, desk.late!.presses, "waits");
}

/** The fault ended. The press that waited has its way to the light. A press on the card of the fault moves the timeline back to it, and the view shows that time. The arrow keys, a press on the timeline and Live move the timeline on. */
async function earlier(shown: Shown, { engine, usb, frames, late }: Desk, { title, needs, needsNow }: { title: string; needs: Needs; needsNow: Needs }) {
  const { view, graph, button, cards, time, expectTitle, expectNeeds } = shown;
  const marked = DMX_LIGHTS.map((light): Line => ["DMX USB Pro", light]);
  const then = view.getByText(/This is \d\d:\d\d:\d\d, \d+ s ago\./);
  const held = async (lines: Line[]) => {
    await expect(button("Live")).toHaveAttribute("aria-pressed", "false");
    await expect(then).toHaveCount(1);
    await expectLines(graph, lines, "light");
    await expect(graph.locator("[data-kind]"), "the light of an earlier time is not known").toHaveCount(0);
  };
  const live = async () => {
    await expect(button("Live")).toHaveAttribute("aria-pressed", "true");
    await expect(then).toHaveCount(0);
  };
  await expectDelays(shown, engine, late!.presses, frames().filter(({ device }) => device === usb.name)[late!.frames].t);
  await expect(button("Timeline")).toHaveAttribute("aria-pressed", "true");
  await expect(button("2 min")).toHaveAttribute("aria-pressed", "true");
  await live();
  await expectLines(graph, [], "light");
  await expectLight(shown);
  await expectReadout(shown);

  await cards.click();
  await held(marked);
  await expectTitle(`${title}.`);
  await expectNeeds(needsNow);
  await expect(time).toHaveAttribute("aria-valuetext", /^\d\d:\d\d:\d\d$/);
  // The first end of the timeline is before the fault, and the last one is now.
  await time.press("Home");
  await held([]);
  await time.press("End");
  await live();
  await time.press("ArrowLeft");
  await expect(button("Live")).toHaveAttribute("aria-pressed", "false");
  await button("Live").click();
  await live();
  await expectTitle(AS_USUAL);
  await expectNeeds(needs);
  const { width } = (await time.boundingBox())!;
  await time.click({ position: { x: width - 16, y: 40 } });
  await expect(button("Live")).toHaveAttribute("aria-pressed", "false");
  await expectLines(graph, [], "light");
  await button("30 s").click();
  await expect(button("30 s")).toHaveAttribute("aria-pressed", "true");
  await button("Live").click();
  await live();
}

/** A time with its unit, for example "1.0 s". */
const TIME = "[\\d.]+ (?:s|ms|µs)";
const AS_USUAL = "All parts run as usual.";
const NO_FINDING = "There is no finding in this time.";
const DDP_NAME = "DDP to 127\\.0\\.0\\.1:\\d+";
type Needs = Array<[name: string, need: "needed" | "optional", connected: boolean]>;
/** The needs of the garage rig with the DMX USB Pro and the APC mini mk2, each one connected or not, and the inputs `others`. */
const needsOf = (usb: boolean, controller = false, ...others: Needs): Needs => [[DDP_NAME, "needed", true], ["DMX USB Pro", "needed", usb], ["APC mini mk2", "optional", controller], ...others];
const NEEDS = needsOf(true);

type Fault = {
  name: string;
  tags: string[];
  /** What the show file has beside the garage rig. */
  extra?: object;
  /** What the test does before the page opens. */
  open?: (desk: Desk) => Promise<void>;
  /** What plays and what comes in before the fault. */
  ready?: (desk: Desk) => Promise<void>;
  /** The frames of 2 s before the fault. By default the UV wash at full and LED Matrix line 2 in red. */
  before?: (span: Span) => void;
  begin?: (desk: Desk) => Promise<void>;
  /** What happens while the test compares the frames. By default 2 s. */
  during?: (desk: Desk) => Promise<void>;
  /** The device with no frame while the fault is there. */
  gone?: string;
  title: string;
  /** The words of the card on what the fault reaches. */
  reach: string;
  incident: Incident;
  /** The lines of the card after a press: what came first, and what came from it. */
  chain: RegExp[];
  /** What the show needs before and after the fault, and while the fault is there. By default the DMX USB Pro is connected and the APC mini mk2 is not. */
  needs?: Needs;
  needsNow?: Needs;
  /** The frames of 2 s with the fault against the frames of 2 s before it. By default they are the same. */
  dmx?: (now: Span, before: Span) => void;
  /** What the view Control shows, before the fault and while it is there. */
  control?: { before: Held; now: Held };
  /** What the picture shows while the fault is there, and what the timeline shows after it. */
  picture?: (shown: Shown, desk: Desk, testInfo: TestInfo) => Promise<void>;
  past?: typeof earlier;
  /** The fault ends. */
  end: (desk: Desk) => Promise<unknown>;
  /** The frames of 2 s after the fault. By default the values are the values from before it. */
  after?: (after: Span, before: Span) => void;
};

/** Both devices get the same values at the same rate as before. */
const same = (now: Span, before: Span) =>
  expect({ usb: { ...now.usb, count: 0 }, strips: { ...now.strips, count: 0 } }, "both outputs send the same values at the same rate").toEqual({ usb: { ...before.usb, count: 0 }, strips: { ...before.strips, count: 0 } });
const valuesOf = ({ usb, strips }: Span) => ({ usb: usb.values, strips: strips.values });

const CABLE: Incident = { cause: [`output ${USB_OUTPUT}`], says: "not connected", reaches: "light", parts: partsOf([`output ${USB_OUTPUT}`], DMX_LIGHTS) };
const NO_FRAME = { count: 0, values: [], gaps: [] };

const PAN = { position: { pan: 400, tilt: 0 } };
/** Cue stack 2 changes the Mover between 100% and 20% each 0.2 s, and holds its position. Cue stack 3 holds the Mover at 60%. The highest intensity wins. */
const MOVER = {
  looks: [...WASH_ONLY, ...stackOf(2, cue(1, 3, 100, 0.2, PAN), cue(1, 3, 20, 0.2, PAN)), ...stackOf(3, cue(1, 3, 60))],
  execute: placesOf(1, 2, 3),
};
const CONFLICT: Incident = { cause: ["cuestack 2", "cuestack 3"], says: "changes between cue stacks", reaches: "light", parts: partsOf([], ["Mover"]) };

/** The light of the Strobe, after the 16 of the Mover, the Haze, the UV wash and the Ball. */
const STROBE_LIGHT = 17;
/** Cue stack 2 is a chase of 1 beat on the Strobe: Red comes in half a beat and goes in half a beat. The desk has the tempo 90 until beats come. */
const chaseAt = (tempo_source: "Audio" | "VirtualDJ") => ({
  tempo: 90,
  tempo_source,
  looks: [...WASH_ONLY, ...stackOf(2, ...[100, 0].map((red) => ({ ...cue(STROBE_LIGHT, 1, 100, 0, { colour: { red, green: 0, blue: 0 } }), fade_in: 0.5 })))],
  execute: placesOf(1),
  time_units: [{ look: 2, unit: "Beats" }],
});
const startChase = async ({ engine }: Desk) => expect(await send(engine, { StartStack: { stack: 2 } })).toMatchObject({ Started: { play: {} } });
/** One frame of the DMX USB Pro at 44 frames a second, rounded up to 0.001 ms: the engine counts its frames in whole ns, so 22 of them are 16 ns less than a beat. */
const USB_FRAME_MS = Math.ceil(1_000_000 / 44) / 1000;
/** The chase makes one pass on each beat of the source, to one frame of the DMX USB Pro and to `off` ms, and LED Matrix line 2 stays red. */
const expectChase = ({ passes, strips }: Span, off = 0) => {
  const gaps = passes.slice(1).map((t, at) => t - passes[at]);
  expect(gaps.length, "the passes of the chase").toBeGreaterThan(1);
  for (const gap of gaps) expect(Math.abs(gap - CLICK_GAP_MS), `the time between 2 passes of the chase: ${gap} ms`).toBeLessThanOrEqual(USB_FRAME_MS + off);
  expect(strips.values).toEqual([RED_LINE]);
};

const BLACKHOLE = "BlackHole";
const AUDIO = { ...chaseAt("Audio"), audio_input: BLACKHOLE };
const AUDIO_NEEDS = needsOf(true, false, ["Audio input", "optional", true]);
const SAMPLE_BYTES = 4 * 30_000;
/** The time after the start of the sound until the chase has the tempo of the sound. */
const LISTEN_MS = 8000;
/** The sound that stops goes on for this time after the frames that the test compares before the fault: the presses of the test also take engine frames. */
const STOP_MS = 200;
/** The next engine time at which the sound or the beats of VirtualDJ can go on with the same grid: a whole count of beats after they started. */
const nextBeat = async ({ clock, sound }: Desk) => sound! + Math.ceil(((await clock.now()) - sound!) / CLICK_GAP_MS) * CLICK_GAP_MS;
/** The desk hears `sound` for LISTEN_MS, and the chase runs. */
async function listen(desk: Desk, sound: Uint8Array<ArrayBuffer>) {
  await listInputs(desk.engine, desk.clock, [BLACKHOLE]);
  await startChase(desk);
  desk.sound = await desk.clock.now();
  await giveSamples(desk.engine, sound, desk.sound, 1);
  await desk.clock.advance(LISTEN_MS);
}

/** The time between 2 messages of the page on the picture that it drew, at least. */
const DREW_MS = 1000;
/** The operator has a slow window: `slowly` keeps the messages of the page back, from the next one on a picture that it drew, until the engine is DREW_MS further. `count` gives the number of these messages until now. */
async function slowWindow({ page, engine, clock }: Desk) {
  const waiting: Array<() => void> = [];
  const events = new EventEmitter();
  let count = 0;
  await page.routeWebSocket(`ws://${engine}/api`, (client) => {
    const server = client.connectToServer();
    client.onMessage((message) => {
      const drew = String(message).startsWith('{"Drew"');
      if (drew) count += 1;
      if (!slow.has(page) || (waiting.length === 0 && !drew)) return server.send(message);
      waiting.push(() => server.send(message));
      events.emit("waits");
    });
  });
  return {
    count: () => count,
    slowly: async () => {
      await drawn(page);
      slow.add(page);
      await clock.advance(DREW_MS);
      await afterEmitted(events, "waits", () => waiting.length, "the page tells the engine that it drew a picture").toBeGreaterThan(0);
      await clock.advance(DREW_MS);
      slow.delete(page);
      waiting.splice(0).forEach((send) => send());
    },
  };
}

/** The operator plugs the APC mini mk2 in. */
async function plugController(desk: Desk) {
  const controller = await desk.midi.plug();
  await afterEmitted(controller.leds, "led", controller.told, "the engine sets each LED").toBe(LEDS);
  desk.controller = controller;
}

/** The time from the first beat to the frames of the test: the last one of 10 beats comes 250 ms before the fault. */
const BEAT_FROM = 750;
/** VirtualDJ sends `count` beats at 120 beats a minute, from the engine time `from` on. */
async function giveBeats({ engine }: Desk, from: number, count: number) {
  for (let n = 0; n < count; n += 1) await giveOs2l(engine, JSON.stringify({ evt: "beat", pos: n, bpm: 60_000 / CLICK_GAP_MS, change: false }), from + n * CLICK_GAP_MS);
}
const BEAT_NEEDS = needsOf(true, false, ["VirtualDJ", "optional", true]);

/** The operator does `act` in the layout Programmer, then opens the layout Engine again. */
async function inProgrammer(page: Page, act: (programmer: ReturnType<typeof programmerOf>) => Promise<void>) {
  await useLayout(page, "Programmer");
  await act(programmerOf(page));
  await openEngine(page);
}
const fixtureButton = (page: Page, name: string) => programmerOf(page).getByRole("group", { name: "Fixtures", exact: true }).getByRole("button", { name, exact: true });

/** The operator sets the UV wash to 50% in the programmer, and lets it go again. */
const holdWash = (page: Page) =>
  inProgrammer(page, async (programmer) => {
    await fixtureButton(page, "UV wash").click();
    for (const [name, pressed] of [["LED Matrix line 2", "false"], ["UV wash", "true"]]) await expect(fixtureButton(page, name)).toHaveAttribute("aria-pressed", pressed);
    await showFader(page, "Intensity");
    await faderTo(programmer.getByRole("slider", { name: "Intensity", exact: true }), 50);
  });
const releaseWash = (page: Page) => inProgrammer(page, (programmer) => programmer.getByRole("button", { name: "Release", exact: true }).click());
/** The programmer holds the UV wash at 50%, so it overrides Cue stack 1. */
const WASH_HELD = {
  title: "The Programmer overrides Cue stack 1",
  reach: "The light does not change.",
  incident: { cause: ["programmer"], says: "is overridden", reaches: "show", parts: ["cuestack 1"] },
  chain: [/^\+0\.0 s\s*Programmer\s*has values for the UV wash$/, /^\+0\.0 s\s*Cue stack 1\s*is overridden$/],
  end: ({ page }: Desk) => releaseWash(page),
};
const BY_PROGRAMMER: Held = { ...PROGRAMMED, "UV wash": [["Programmer"], [], []] };
const expectHalf = (span: Span) => expect(valuesOf(span), "the UV wash has the 50% of the programmer").toEqual({ usb: [[[21, 5], [27, 128]]], strips: [RED_LINE] });

const STATES = ["@ENGINE-RECORDS", "@ENGINE-PROJECTION", "@ENGINE-NEEDS"];
const CONTROL = ["@ENGINE-RECORDS", "@ENGINE-PROJECTION", "@ENGINE-GRAPH"];

const FAULTS: Fault[] = [
  {
    tags: [...STATES, "@SMALL-REST", "@DELAY-ONE-ROW"],
    name: "The operator pulls the DMX cable: the view Engine names the DMX USB Pro and its 5 lights, which keep their last values, and the LED Matrix lines get the same frames as before",
    begin: ({ usb }) => usb.unplug(),
    gone: USB_GONE,
    title: "DMX USB Pro: not connected",
    reach: keep(DMX_LIGHTS),
    incident: CABLE,
    chain: [/^\+\d+\.\d s\s*DMX USB Pro\s*not connected$/, /^\+\d+\.\d s\s*Mover, Haze, UV wash, Ball and Strobe\s*get no DMX$/],
    needsNow: needsOf(false),
    dmx: ({ usb, strips }, before) => {
      expect(usb, "the DMX USB Pro gets no frame").toEqual(NO_FRAME);
      expect({ values: strips.values, gaps: strips.gaps }, "the LED Matrix lines get the same values at the same rate").toEqual({ values: before.strips.values, gaps: before.strips.gaps });
    },
    picture: cablePicture,
    past: earlier,
    end: plugAgain,
  },
  {
    tags: STATES,
    name: "The computer is busy and wakes the engine late: the view Engine names the engine as the cause, both outputs miss frames, and each light keeps its last values",
    begin: ({ engine }) => lateBy(engine, LATE_MS),
    title: "Engine: the computer is busy",
    reach: keep(LIGHTS),
    incident: { cause: ["engine"], says: "the computer is busy", reaches: "light", parts: partsOf(["engine", `output ${DDP_OUTPUT}`, `output ${USB_OUTPUT}`], LIGHTS) },
    chain: [/^\+0\.0 s\s*Engine\s*the computer is busy\b.*\busual\b/, /^\+\d+\.\d s\s*DDP to .* and DMX USB Pro\s*miss(es)? frames/, /^\+\d+\.\d s\s*Mover, .* and LED Matrix line 4\s*get no DMX$/],
    dmx: (now, before) => {
      for (const output of ["usb", "strips"] as const) {
        // The engine sends the late frames after that, so the rate holds, and the count of 2 s does not say what the device missed.
        expect(now.waits[output], `${output} gets no frame while the engine is late`).toBeGreaterThan(LATE_MS);
        expect(before.waits[output], `${output} gets each frame in time before`).toBeLessThan(LATE_MS / 2);
        expect(now[output].values, `${output} gets the values from before`).toEqual(before[output].values);
      }
    },
    end: ({ engine }) => lateBy(engine, 0),
  },
  {
    // The outputs of an engine that starts are no fault until a frame fails (FAULT-LINE). A controller that was never there since the start has no finding: only the needs name it.
    tags: STATES,
    name: "The engine ends by force and starts again without the DMX adapter: the view Engine says that the engine starts again, that the show needs the DMX USB Pro, and that the controller is optional",
    begin: async ({ page, own, show, usb, clock }) => {
      await afterFile(`${show}.playing`, () => existsSync(`${show}.playing`), "the show knows what plays").toBe(true);
      await clock.now();
      await usb.unplug();
      await own.end();
      await own.startAgain();
      await expect(page.getByTestId("status")).toHaveText("disconnected");
      await page.clock.runFor(RETRY_MS);
      await expect(page.getByTestId("status")).toHaveText("connected");
      await expect(playAgain(page)).toHaveCount(1);
    },
    gone: USB_GONE,
    title: "Engine: starts again",
    reach: keep(DMX_LIGHTS),
    incident: { cause: ["engine"], says: "starts again", reaches: "light", parts: partsOf(["engine", `output ${USB_OUTPUT}`], DMX_LIGHTS) },
    chain: [/^\+0\.0 s\s*Engine\s*starts again$/, /^\+\d+\.\d s\s*DMX USB Pro\s*not connected$/, /^\+\d+\.\d s\s*Mover, Haze, UV wash, Ball and Strobe\s*get no DMX$/],
    needsNow: needsOf(false),
    dmx: ({ usb, strips }, before) => {
      expect(usb, "the DMX USB Pro gets no frame").toEqual(NO_FRAME);
      expect({ values: strips.values, gaps: strips.gaps }, "the LED Matrix lines are dark, because the desk starts nothing by itself").toEqual({ values: [[]], gaps: before.strips.gaps });
    },
    end: plugAgain,
    after: (span) => expect(valuesOf(span), "the engine starts nothing by itself").toEqual({ usb: [AT_REST], strips: [[]] }),
  },
  {
    tags: CONTROL,
    name: "Two cue stacks take the Mover from each other: the view Engine names both cue stacks and the Mover, whose intensity goes between 100% and 60%, and no other light has a finding",
    extra: MOVER,
    ready: ({ page }) => toggle(page, 2, true),
    before: (span) => expect(valuesOf(span)).toEqual({ usb: [moverAt(255), moverAt(51)], strips: [RED_LINE] }),
    begin: async ({ page }) => {
      await toggle(page, 3, true);
      await openEngine(page);
    },
    title: "Cue stack 2 and Cue stack 3 both control Mover",
    reach: "Mover changes between cue stacks.",
    incident: CONFLICT,
    control: { before: { ...AT_START, Mover: [["Cue stack 2"], [], ["Cue stack 2"]] }, now: { ...AT_START, Mover: [["Cue stack 2", "Cue stack 3"], [], ["Cue stack 2"]] } },
    chain: [/^\+0\.0 s\s*Cue stack 2 and Cue stack 3\s*take control from each other$/, /^\+0\.0 s\s*Mover\s*changes between cue stacks$/],
    dmx: (now) => expect(valuesOf(now)).toEqual({ usb: [moverAt(153), moverAt(255)], strips: [RED_LINE] }),
    end: async ({ page }) => {
      await toggle(page, 3, false);
      await openEngine(page);
    },
  },
  {
    // The programmer also holds LED Matrix line 2, which no cue stack plays: this is no finding.
    tags: CONTROL,
    name: "The programmer holds the only light of a cue stack: the view Engine names the programmer, the UV wash and Cue stack 1, and the UV wash has the value of the programmer",
    begin: ({ page }) => holdWash(page),
    ...WASH_HELD,
    control: { before: AT_START, now: BY_PROGRAMMER },
    dmx: expectHalf,
  },
  {
    // The programmer has the UV wash before the cue stack starts, so no channel goes from the cue stack to the programmer.
    tags: CONTROL,
    name: "A cue stack starts while the programmer holds its only light: the view Engine names the programmer, the UV wash and Cue stack 1, and the UV wash keeps the value of the programmer until Release",
    ready: async ({ page }) => {
      await toggle(page, 1, false);
      await holdWash(page);
    },
    before: expectHalf,
    begin: async ({ page }) => {
      await toggle(page, 1, true);
      await openEngine(page);
    },
    ...WASH_HELD,
    control: { before: BY_PROGRAMMER, now: BY_PROGRAMMER },
    after: (span) => expect(valuesOf(span), "Cue stack 1 has the UV wash").toEqual({ usb: [UV_WASH], strips: [RED_LINE] }),
  },
  {
    // The sound click_120 has a bass note between 2 clicks, and the desk hears a beat there too. The clock does not follow it (AUDIO-LOCK), so before the fault nothing is "not steady".
    tags: CONTROL,
    name: "The sound of the Audio input stops: the view Engine says that nothing new comes, no light has a finding, and a chase of 1 beat goes on at the tempo of the sound",
    extra: AUDIO,
    ready: (desk) => listen(desk, clickTrack().subarray(0, ((LISTEN_MS + 2 * SPAN_MS + STOP_MS) / 1000) * SAMPLE_BYTES)),
    before: expectChase,
    title: "Audio input: nothing new comes",
    reach: "The light does not change.",
    incident: { cause: ["audio"], says: "nothing new comes", reaches: "desk", parts: ["audio"] },
    chain: [new RegExp(`^\\+0\\.0 s\\s*Audio input\\s*nothing new comes: ${TIME}, usual ${TIME}$`)],
    needs: AUDIO_NEEDS,
    needsNow: AUDIO_NEEDS,
    dmx: (now) => expectChase(now),
    end: async (desk) => giveSamples(desk.engine, clickTrack(), await nextBeat(desk), 1),
    after: (span) => expectChase(span),
  },
  {
    tags: CONTROL,
    name: "VirtualDJ sends no more beats: the view Engine says that nothing new comes, no light has a finding, and a chase of 1 beat goes on at the last tempo",
    extra: chaseAt("VirtualDJ"),
    ready: async (desk) => {
      await startChase(desk);
      desk.sound = await desk.clock.now();
      await giveBeats(desk, desk.sound, 10);
      await desk.clock.advance(BEAT_FROM);
    },
    before: expectChase,
    title: "VirtualDJ: nothing new comes",
    reach: "The light does not change.",
    incident: { cause: ["virtualdj"], says: "nothing new comes", reaches: "desk", parts: ["virtualdj"] },
    chain: [new RegExp(`^\\+0\\.0 s\\s*VirtualDJ\\s*nothing new comes: ${TIME}, usual ${TIME}$`)],
    needs: BEAT_NEEDS,
    // The link is there, as with a deck that holds.
    needsNow: BEAT_NEEDS,
    dmx: (now) => expectChase(now),
    end: async (desk) => giveBeats(desk, await nextBeat(desk), 10),
    after: (span) => expectChase(span),
  },
  {
    tags: CONTROL,
    name: "The operator unplugs the APC mini mk2: the view Engine names it, no light has a finding, and both outputs send the same values at the same rate",
    ready: plugController,
    begin: async ({ controller, engine }) => {
      await controller!.unplug();
      await afterPicture(engine, (picture) => picture.controller?.name ?? null).toBe(null);
    },
    title: "APC mini mk2: not connected",
    reach: "The light does not change.",
    incident: { cause: ["controller"], says: "not connected", reaches: "desk", parts: ["controller"] },
    chain: [/^\+0\.0 s\s*APC mini mk2\s*not connected$/],
    needs: needsOf(true, true),
    needsNow: needsOf(true, false),
    end: plugController,
  },
  {
    // The engine is 1 s further when it hears that the page drew a picture, 2 times. The last wait closes the reading of the second time.
    tags: CONTROL,
    name: "The desk window is slow: the view Engine says how late it draws a picture and what is usual, no light has a finding, and both outputs send the same values at the same rate",
    open: async (desk) => void (desk.window = await slowWindow(desk)),
    ready: async ({ clock, window }) => {
      for (let step = 0; step < 5; step += 1) await clock.advance(DREW_MS);
      expect(window!.count(), "the page tells the engine each second that it drew a picture").toBeGreaterThan(0);
    },
    during: async ({ clock, window }) => {
      for (let time = 0; time < 2; time += 1) await window!.slowly();
      await clock.advance(SPAN_MS / 4);
    },
    title: "Desk window: slower than usual",
    reach: "The light does not change.",
    incident: { cause: ["window"], says: "slower than usual", reaches: "desk", parts: ["window"] },
    chain: [new RegExp(`^\\+0\\.0 s\\s*Desk window\\s*slower than usual: 1\\.\\d s, usual ${TIME}$`)],
    end: async ({ clock }) => {
      for (let step = 0; step < 3; step += 1) await clock.advance(DREW_MS);
    },
  },
  {
    // Before the fault, 24 clicks come in time. The clicks that follow are 60 ms early or late, one after the other, so the clock moves the beats of the chase too.
    tags: CONTROL,
    name: "The beats of the sound come at uneven times: the view Engine says that the tempo is not steady, and the chase of 1 beat makes the same number of passes",
    extra: AUDIO,
    ready: (desk) => listen(desk, unevenClicks()),
    before: expectChase,
    begin: ({ clock }) => clock.advance(SPAN_MS),
    title: "Tempo: not steady",
    reach: "The light does not change.",
    incident: { cause: ["tempo"], says: "not steady", reaches: "desk", parts: ["tempo"] },
    chain: [new RegExp(`^\\+0\\.0 s\\s*Tempo\\s*not steady: ${TIME}, usual ${TIME}$`)],
    needs: AUDIO_NEEDS,
    needsNow: AUDIO_NEEDS,
    dmx: (now) => expectChase(now, 2 * UNEVEN.by),
    end: ({ clock }) => clock.advance(3 * SPAN_MS),
    after: (span) => expectChase(span, UNEVEN.by),
  },
];

for (const { name, tags, extra = {}, open, ready, before: expectBefore, begin, during, gone, title, reach, incident, chain, needs = NEEDS, needsNow = needs, dmx = same, control, picture, past, end, after: expectAfter } of FAULTS)
  test.describe(() => {
    test.use({ extra });
    test(name, { tag: ["@ENGINE-VIEW", ...tags] }, async ({ page, engine, own, clock, show, adapters, midi, devices, frames, spanOf }, testInfo) => {
      const desk: Desk = { page, engine, clock, own, show, adapters, midi, usb: devices.usb, frames };
      await open?.(desk);
      await light(desk);
      await ready?.(desk);
      const shown = await showEngine(page);
      const { view, graph, cards, findings, expectTitle, expectNeeds } = shown;
      await clock.advance(SPAN_MS);
      const before = await spanOf(() => clock.advance(SPAN_MS));
      if (expectBefore) expectBefore(before);
      else expect(valuesOf(before), "the frames before the fault").toEqual({ usb: [UV_WASH], strips: [RED_LINE] });
      expect(await incidentsOf(engine), "no incident before the fault").toEqual([]);
      await expectTitle(AS_USUAL);
      await expect(view.getByText(NO_FINDING, { exact: true })).toHaveCount(1);
      await expect(cards).toHaveCount(0);
      await expectNeeds(needs);
      await expect(graph.locator("path[data-level]"), "no line is marked before the fault").toHaveCount(0);
      if (control) {
        await expectControl(shown, control.before);
        await choose(shown, "Signal");
      }

      await begin?.(desk);
      dmx(await spanOf(() => (during ? during(desk) : clock.advance(SPAN_MS, gone)), gone), before);
      const then = await projection(engine);
      expect(incidentsIn(then), "one incident with its cause and what it reaches").toEqual([{ ...incident, open: true }]);
      await expectTitle(`${title}.`);
      await expect(cards, "one card for one fault").toHaveCount(1);
      await expect(cards).toContainText(title);
      await expect(cards).toContainText(reach);
      await cards.click();
      await expect(cards).toHaveAttribute("aria-expanded", "true");
      await expect(findings.getByRole("listitem")).toHaveText(chain);
      // The second press closes the card: the title line follows the time again.
      await cards.click();
      await expect(cards).toHaveAttribute("aria-expanded", "false");
      await expectNeeds(needsNow);
      await picture?.(shown, desk, testInfo);
      if (control) {
        await expectControl(shown, control.now);
        await choose(shown, "Signal");
      }

      await end(desk);
      await clock.advance(SPAN_MS);
      const after = await spanOf(() => clock.advance(SPAN_MS));
      if (expectAfter) expectAfter(after, before);
      else expect(valuesOf(after), "the frames after the fault").toEqual(valuesOf(before));
      expect(await incidentsOf(engine), "the incident ended, and there is no other one").toEqual([{ ...incident, open: false }]);
      await expectTitle(AS_USUAL);
      await expect(view.getByText(new RegExp(`The last finding ended at .*: ${title}\\.`))).toHaveCount(1);
      await expectNeeds(needs);
      await past?.(shown, desk, { title, needs, needsNow });

      // A question about the time of the fault gives the answer from then, and it changes nothing in the answer of now.
      const { as_of, incidents, needs: needed } = await projection(engine, then.as_of);
      expect({ as_of, incidents, needs: needed }, "the answer about the time of the fault").toEqual({ as_of: then.as_of, incidents: then.incidents, needs: then.needs });
      expect(await incidentsOf(engine), "the answer of now").toEqual([{ ...incident, open: false }]);
    });
  });

test("60 s with no fault: the view Engine has no finding and no lost record, both outputs get the same values at the same rate, the view Delay names the cue stack that a press ends, and a question reads only the records that are new", { tag: ["@ENGINE-VIEW", "@ENGINE-RECORDS", "@ENGINE-PROJECTION", "@ENGINE-NEEDS", "@EDIT-DELAY", "@STOP-PRESS-WAY", "@UI-EXECUTE", "@SMALL-REST", "@DELAY-ONE-ROW"] }, async ({ page, engine, clock, show, devices, frames, spanOf }) => {
  await light({ page, engine, show });
  const shown = await showEngine(page);
  const { view, cards, expectTitle, expectNeeds } = shown;
  const { usb, strips } = await spanOf(async () => {
    for (let step = 0; step < 6; step += 1) await clock.advance(STEP_MS);
  });
  expect({ usb: usb.values, strips: strips.values }).toEqual({ usb: [UV_WASH], strips: [RED_LINE] });
  expect({ usb: usb.gaps.length, strips: strips.gaps.length }, "each device gets its frames at one rate").toEqual({ usb: 1, strips: 1 });
  await expectTitle(AS_USUAL);
  await expect(page.locator('[data-view="Engine"] > .k-view[data-canvas] > .k-view-side').getByText(NO_FINDING, { exact: true }), "the side of the canvas says that there is no finding").toHaveCount(1);
  await expect(view.getByText(/^Data [\d.]+ s old$/), "the view says how old its data is").toHaveCount(1);
  await expect(view.getByText(/Records lost/), "no record is lost").toHaveCount(0);
  await expect(cards).toHaveCount(0);
  await expectNeeds(needsOf(true));
  await expectDelays(shown, engine);
  const { presses } = await projection(engine);
  const starts = presses.filter(({ play }) => play && nameOf(play) === "cuestack 1");
  expect(starts.map(({ from }) => from && nameOf(from)), "Record is an edit, and its press on Cue stack 1 came from the page").toEqual(["window"]);

  // The operator stops Cue stack 1, which has no Fade out: from the next frame on, the UV wash is dark. The way of this press names the cue stack that it ended.
  const pressed = await clock.now();
  const before = frames().filter(({ device }) => device === devices.usb.name).length;
  const stopped = await spanOf(async () => {
    await toggle(page, 1, false);
    await openEngine(page);
    await clock.advance(SPAN_MS);
  });
  expect({ usb: stopped.usb.values, strips: stopped.strips.values }, "the frames after the stop").toEqual({ usb: [AT_REST], strips: [RED_LINE] });
  await expectDelays(shown, engine, [pressed], frames().filter(({ device }) => device === devices.usb.name)[before].t, END_WAY);

  // DELAY-ONE-ROW: a press of 0.1 s starts Cue stack 1 again and has 1 row, also with its release. A press of 0.4 s stops it, and has 1 row too.
  const pressFor = async (ms: number, on: boolean) => {
    await useLayout(page, "Show");
    await stack(page, 1).hover();
    const at = await clock.now();
    await page.mouse.down();
    await settled(page);
    await clock.advance(ms);
    await page.mouse.up();
    await expect(stack(page, 1)).toHaveAttribute("aria-pressed", String(on));
    const { usb } = await spanOf(() => clock.advance(SPAN_MS));
    await openEngine(page);
    return { at, lit: usb.values };
  };
  const short = await pressFor(100, true);
  expect(short.lit, "the light is on").toEqual([UV_WASH]);
  const long = await pressFor(400, false);
  expect(long.lit, "the UV wash is at rest").toEqual([AT_REST]);
  await expectDelays(shown, engine, [long.at, short.at, pressed]);

  // Only a question reads records. The other layouts ask none.
  await useLayout(page, "Show");
  const { incidents, lost, errors, as_of } = await projection(engine);
  expect({ incidents, lost, errors }).toEqual({ incidents: [], lost: 0, errors: [] });
  const again = await projection(engine);
  expect({ records: again.read.records, as_of: again.as_of }, "nothing is new").toEqual({ records: 0, as_of });
  await clock.advance(SPAN_MS);
  const later = await projection(engine);
  expect(later.read.records, "the records of the last 2 s are new").toBeGreaterThan(0);
  expect(later.as_of, "the data is newer").toBeGreaterThan(as_of);

  // The first question about a picked part reads the records of its last 2 minutes again, and says so. A question of another window, with no part, does not make it do this again.
  const output = { kind: "output", number: USB_OUTPUT } as const;
  const picked = await askWith(engine, output);
  expect(picked.read.records, "the records of the 2 minutes before the pick").toBeGreaterThan(later.read.records);
  await askWith(engine);
  const { read, readings } = await askWith(engine, output);
  expect(readings, "the values of the picked part").toEqual(picked.readings);
  expect(read, "nothing is new").toEqual({ records: 0, steps: 0 });
});

test.describe(() => {
  test.use({ extra: MOVER });
  test("Nobody asks for 2 minutes and the ring is full: both outputs get the same frames as with questions, the view Engine names the lost records, and the next faults have the correct cause, also a cue stack that started before the loss", { tag: ["@ENGINE-VIEW", "@ENGINE-RECORDS", "@ENGINE-PROJECTION", "@ENGINE-GRAPH"] }, async ({ page, engine, clock, devices, spanOf }) => {
    const STEPS = 12;
    const steady = [[6, 153], [14, 153], ...AT_REST];
    expect(await send(engine, { StartStack: { stack: 3 } })).toMatchObject({ Started: { play: {} } });
    await clock.advance(SPAN_MS);
    const reads: number[] = [];
    const asked = await spanOf(async () => {
      for (let step = 0; step < STEPS; step += 1) {
        await clock.advance(STEP_MS);
        const { lost, read } = await projection(engine);
        expect(lost, "a ring that somebody reads loses nothing").toBe(0);
        reads.push(read.records);
      }
    });
    expect(asked.usb.values).toEqual([steady]);
    // A question about the past starts from the nearest copy of the state, and not from the first record.
    const { as_of } = await projection(engine);
    const past = await projection(engine, as_of - (STEPS / 2) * STEP_MS);
    expect({ as_of: past.as_of, incidents: past.incidents }).toEqual({ as_of: as_of - (STEPS / 2) * STEP_MS, incidents: [] });
    expect(past.read.records, `a question about the time 1 minute before reads the records of at most 20 s: ${reads}`).toBeLessThanOrEqual(2 * Math.max(...reads));

    const alone = await spanOf(() => clock.advance(STEPS * STEP_MS));
    for (const output of ["usb", "strips"] as const) {
      expect({ ...alone[output], count: 0 }, `${output} gets the same values at the same rate`).toEqual({ ...asked[output], count: 0 });
      // The two spans start at another part of a frame period.
      expect(Math.abs(alone[output].count - asked[output].count), `${output} gets as many frames`).toBeLessThanOrEqual(1);
    }
    const { lost, incidents } = await projection(engine);
    expect(lost).toBeGreaterThan(0);
    expect(incidents, "lost records are no fault").toEqual([]);

    await page.goto(`/?engine=ws://${engine}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");
    const { view, cards, expectTitle } = await showEngine(page);
    await clock.advance(SPAN_MS);
    await expectTitle(AS_USUAL);
    await expect(view.getByText(`Records lost: ${lost}`, { exact: true })).toHaveCount(1);

    await toggle(page, 2, true);
    await openEngine(page);
    await clock.advance(SPAN_MS);
    expect(await incidentsOf(engine), "both cue stacks are the cause").toEqual([{ ...CONFLICT, open: true }]);
    await toggle(page, 2, false);
    await openEngine(page);
    await clock.advance(SPAN_MS);
    await expectTitle(AS_USUAL);

    await devices.usb.unplug();
    await clock.advance(SPAN_MS, USB_GONE);
    await expectTitle("DMX USB Pro: not connected.");
    await expect(cards.first()).toContainText(keep(DMX_LIGHTS));
    expect(await incidentsOf(engine)).toEqual([{ ...CONFLICT, open: false }, { ...CABLE, open: true }]);
  });
});

/** An own file of rules: a lost output says `says`, and the 3 views stay. */
const ownRules = (says: string) =>
  [
    `rule Gone at output when state is lost says "${says}"`,
    'rule Keeps the light at light when state is held says "keeps its last values"',
    "view Signal parts all lines data shows measure",
    "view Control parts play light lines control shows control",
    "view Delay parts all lines press shows press",
  ].join("\n");
const DEFAULT_RULE = /rule Not connected +at input output +when state is lost +says "not connected"/;

/** The records that the engine keeps (`crates/engine-server/src/engine_history.rs`). */
const HISTORY = 524_288;
/** Windows tell the engine `count` times that they drew a picture: each time is one record. */
async function drewMany(engine: string, count: number) {
  const PART = 10_000;
  const windows = await connect(engine);
  for (let sent = 0; sent < count; sent += PART) await Promise.all(Array.from({ length: Math.min(PART, count - sent) }, () => windows.request({ Drew: { at: 0 } })));
  windows.close();
}

/** The engine of the test has its own file of rules (`--engine-rules`). There is no file yet. */
const withRules = test.extend({ engineRules: async ({}, use, testInfo) => use(testInfo.outputPath("engine-rules.txt")) });

withRules("The operator has his own rules: a changed file counts at the next question, a wrong line shows its number and the other lines count, the tab Rules writes the file, and Default rules removes it", { tag: ["@ENGINE-VIEW", "@ENGINE-PROJECTION"] }, async ({ page, engine, engineRules, clock, show, devices }) => {
  const file = engineRules!;
  await light({ page, engine, show });
  const shown = await showEngine(page);
  const { view, button, rules, expectTitle } = shown;
  const saysOfCable = async () => {
    const { incidents, errors } = await projection(engine);
    return { says: incidents.map(({ says }) => says), wrong: errors.map(({ line }) => line) };
  };
  const later = () => clock.advance(SPAN_MS, USB_GONE);

  await choose(shown, "Rules");
  await expect(rules).toHaveValue(DEFAULT_RULE);
  expect(existsSync(file), "no own file before an edit").toBe(false);
  await devices.usb.unplug();
  await later();
  await expectTitle("DMX USB Pro: not connected.");

  // The file changes outside the desk. Its last line is wrong.
  const outside = `${ownRules("is gone")}\nrule Broken at nothing when state is lost says "x"`;
  writeFileSync(file, outside);
  expect(await saysOfCable(), "the next question has the new rules").toEqual({ says: ["is gone"], wrong: [6] });
  await later();
  await expectTitle("DMX USB Pro: is gone.");
  await expect(rules).toHaveValue(outside);
  await expect(view.getByRole("listitem").filter({ hasText: /^Line 6: There is no part or kind "nothing"\.$/ })).toHaveCount(1);
  await expect(view.getByRole("listitem").filter({ hasText: /^Gone\s*1 finding$/ })).toHaveCount(1);

  await rules.fill(ownRules("is away"));
  await afterFile(file, () => readFileSync(file, "utf8"), "the desk writes the own file").toBe(ownRules("is away"));
  expect(await saysOfCable()).toEqual({ says: ["is away"], wrong: [] });
  await later();
  await expectTitle("DMX USB Pro: is away.");
  await expect(view.getByRole("listitem").filter({ hasText: /^Line \d+:/ })).toHaveCount(0);

  await button("Default rules").click();
  await afterFile(file, () => existsSync(file), "Default rules removes the own file").toBe(false);
  await expect(rules).toHaveValue(DEFAULT_RULE);
  expect(await saysOfCable()).toEqual({ says: ["not connected"], wrong: [] });
  await later();
  await expectTitle("DMX USB Pro: not connected.");

  // Nobody asks until the history of the engine is full, and the file changes in this time. The records come from windows that drew a picture, so no engine frame runs. The oldest copy of the state is then gone.
  await saysOfCable();
  await drewMany(engine, HISTORY + 2);
  writeFileSync(file, outside);
  expect((await saysOfCable()).wrong, "the question after a full history has the new rules").toEqual([6]);
});

/**
 * The engine of the test has a folder for its session logs (`--session-logs`). The folder is not there yet.
 * The computer names the collector of the test, a header and an attribute to each program that uses OpenTelemetry: the engine must use none of them.
 */
const withLogs = test.extend<{ collector: Collector }>({
  sessionLogs: async ({}, use, testInfo) => use(testInfo.outputPath("session-logs")),
  collector: async ({}, use) => {
    const collector = await openCollector();
    await use(collector);
    await collector.close();
  },
  environment: async ({ collector }, use) => use({ OTEL_EXPORTER_OTLP_ENDPOINT: collector.address, OTEL_EXPORTER_OTLP_HEADERS: "x-computer=club", OTEL_RESOURCE_ATTRIBUTES: "host.name=club" }),
});

/** The lines of the choices, without their numbers. */
const choicesOf = (lines: LogLine[]) => lines.flatMap(({ n: _, press, midi, ...line }) => (press || midi ? [] : [line]));
/** Each text in `value`, in short. */
const textsIn = (value: unknown): string[] => (typeof value === "string" ? [value] : typeof value === "object" && value !== null ? [...new Set(Object.values(value).flatMap(textsIn))].sort() : []);

/** The choice of the tab Session log. */
const logChoice = ({ view }: Shown) => view.getByRole("group", { name: "Session log", exact: true });
type LogChoice = "Off" | "Metrics" | "Metrics and traces";
const expectChoice = (shown: Shown, name: LogChoice) => expect(logChoice(shown).locator('[aria-pressed="true"]')).toHaveText(name);

/** The operator opens the tab Session log. */
async function openLog(shown: Shown) {
  await openEngine(shown.view.page());
  await choose(shown, "Session log");
  await expect(logChoice(shown).getByRole("button")).toHaveText(["Off", "Metrics", "Metrics and traces"]);
  for (const control of [shown.button("Session log"), logChoice(shown), collectorField(shown)]) await expect(control, "the tab and its controls are in the window").toBeInViewport({ ratio: 1 });
}

/** The operator selects `name`. The file has each line up to now when the engine answers. It gives what `GET /load` answers then. */
async function chooseLog(shown: Shown, engine: string, name: LogChoice): Promise<object> {
  await openLog(shown);
  await logChoice(shown).getByRole("button", { name, exact: true }).click();
  await expectChoice(shown, name);
  await settled(shown.view.page());
  return loadOf(engine);
}

/** The address of the collector: Enter saves it, and an address that does not fit stays in the field with a reason. */
const collectorField = ({ view }: Shown) => view.getByRole("textbox", { name: "Collector", exact: true });
async function typeCollector(shown: Shown, address: string) {
  await expect(collectorField(shown), "the tab Session log has the field Collector").toHaveCount(1);
  await collectorField(shown).fill(address);
  await collectorField(shown).press("Enter");
}
/** The tab says if the collector took the last request: "answers", or "no answer". With no address it says "none in this session". */
const expectCollector = ({ view }: Shown, says: "answers" | "no answer" | "none in this session") => expect(view.locator("dt").filter({ hasText: /^Collector$/ }).locator("xpath=following-sibling::dd[1]")).toHaveText(says);

/**
 * Each number of the load of a session log with the name of its metric: the keys on its way, and then for an entry of a list the number of its output, for example `outputs.press.count 1`. An entry with no output has its place in the list, counted from 1. A time is in seconds.
 * A part with no value has no metric. The engine time `at` of the load is no metric.
 */
function metricsOf(value: unknown, keys: string[] = [], entry = ""): Array<[string, number]> {
  if (typeof value === "number") return keys[0] === "at" ? [] : [[keys.join(".") + entry, value]];
  if (Array.isArray(value)) return value.flatMap((each: { output?: number } | null, at) => metricsOf(each, keys, ` ${each?.output ?? at + 1}`));
  if (typeof value !== "object" || value === null) return [];
  if ("secs" in value) return [[keys.join(".") + entry, Number(value.secs) + Number((value as { nanos?: number }).nanos) / 1e9]];
  return Object.entries(value).flatMap(([key, each]) => (key === "output" ? [] : metricsOf(each, [...keys, key], entry)));
}
/** The places in the list of the load of the FX that run. */
const placesOfFx = (metrics: Array<[string, number]>) => metrics.flatMap(([name]) => /^fx\.work\.count (\d)$/.exec(name)?.slice(1) ?? []);
/** How many presses each output took, from the metrics of a load. */
const pressesTaken = (metrics: Array<[string, number]>) => Object.fromEntries(metrics.filter(([name]) => name.startsWith("outputs.press.count ")));

async function loadOf(engine: string): Promise<object> {
  const answer = await fetch(`http://${engine}/load`);
  expect(answer.status, "GET /load answers 200").toBe(200);
  const { Load } = (await answer.json()) as { Load: { outputs: Array<{ output: number }> } };
  expect(Load.outputs.map(({ output }) => output)).toEqual([DDP_OUTPUT, USB_OUTPUT]);
  return Load;
}

/** `load` as the session log has it: a script has no file name and no text of its fault. */
const inLog = (load: object) => ({ ...load, scripts: (load as { scripts: object[] }).scripts.map((script) => Object.fromEntries(Object.entries(script).filter(([field]) => field !== "file" && field !== "fault"))) });

/** The engine time of a press, and the time of the first frame of each output after it, in whole µs. */
type Followed = { at: number; outputs: Array<{ output: number; at: number }> };
/** A press on Cue stack 1 as the session log has it, with its times in whole µs. In virtual time the engine and the window need no time for it. An engine frame starts when the next output needs one. */
const lineOf = ({ at, outputs }: Followed, act: string, from: string, ago: number | null) => ({ at, act, from, play: { kind: "cuestack", number: 1 }, ago, read: 0, frame: { at: Math.min(...outputs.map(({ at }) => at)), work: 0 }, outputs, waits: [] as number[] });
const inUs = ({ at, ago, read, frame, outputs, ...press }: Logged) => ({
  ...press, at: logged(at), ago: ago === null ? null : logged(ago), read: logged(read),
  frame: { at: logged(frame.at), work: logged(frame.work) },
  outputs: outputs.map(({ output, at }) => ({ output, at: logged(at) })).sort((one, other) => one.output - other.output),
});

/** A song of the show, and a name of Cue stack 1. A group has the title too. A session log has no text of them. */
const SONG = { path: "/Music/Night drive/Midnight City.mp3", hash: "ab".repeat(32), title: "Midnight City", length: 180_000 };
const SONG_STACK = `Cue stack 1 ${SONG.title}`;
/** The time from a press in the window until the window sends its command, in ms. */
const WINDOW_MS = 7;

withLogs.describe(() => {
  withLogs.use({ extra: { songs: [SONG] } });
  withLogs("The operator selects Off, Metrics, or Metrics and traces for the session: at Off there is no file, Metrics writes the load, and with the traces each press is in the file with the times of its frames at the outputs, with no name, no path and no audio. Nothing goes over the network until the operator types the address of a collector: then it gets each press and the load with the numbers of the file. The outputs do the same in each mode, and also when the collector is lost", { tag: ["@ENGINE-VIEW", "@SESSION-LOG", "@SMALL-REST", "@DELAY-ONE-ROW"] }, async ({ page, engine, sessionLogs, collector, clock, show, midi, devices, frames, spanOf }) => {
    const folder = sessionLogs!;
    const pad = padAt(1, 1);
    await light({ page, engine, show });
    const shown = await showEngine(page);
    const controller = await midi.plug();
    await afterEmitted(controller.leds, "led", controller.told, "the engine sets each LED").toBe(LEDS);

    const follow = async (press: () => Promise<unknown>): Promise<Followed & { span: Span }> => {
      const at = us(await clock.now());
      const of = ({ name }: { name: string }) => frames().filter(({ device }) => device === name);
      const [strips, usb] = [of(devices.strips).length, of(devices.usb).length];
      const span = await spanOf(async () => {
        await press();
        await clock.advance(SPAN_MS);
      });
      return { at, outputs: [{ output: DDP_OUTPUT, at: us(of(devices.strips)[strips].t!) }, { output: USB_OUTPUT, at: us(of(devices.usb)[usb].t!) }], span };
    };
    /** The operator stops Cue stack 1 on the page, and starts it again with its pad. */
    const pressTwice = async () => {
      const stopped = await follow(() => toggle(page, 1, false));
      const started = await follow(async () => {
        controller.press(pad);
        await expect(stack(page, 1)).toHaveAttribute("aria-pressed", "true");
        controller.release(pad);
      });
      expect([valuesOf(stopped.span), valuesOf(started.span)], "the UV wash goes dark and comes back").toEqual([{ usb: [AT_REST], strips: [RED_LINE] }, { usb: [UV_WASH], strips: [RED_LINE] }]);
      return { stopped, started };
    };
    const only = () => onlyLog(folder);
    const sameAsOff = ({ stopped, started }: Awaited<ReturnType<typeof pressTwice>>) => {
      same(stopped.span, off.stopped.span);
      same(started.span, off.started.span);
    };

    await openLog(shown);
    await expectChoice(shown, "Off");
    await loadOf(engine);
    const off = await pressTwice();
    expect(logsIn(folder), "at Off there is no file").toEqual([]);

    const loads = [await chooseLog(shown, engine, "Metrics")];
    const { name } = only();
    await expect(shown.view, "the tab names the file").toContainText(name);
    const metrics = await pressTwice();

    // From now on 2 FX of Cue stack 1 give the UV wash the values that it has: a colour, and a script that finds no red, green and blue. The script starts later, so the load has another count of frames at each place.
    const { fixture } = (await query(engine)).patch.find(({ name }) => name === "UV wash")!;
    expect(await send(engine, { SetGroup: { name: SONG.title, members: [{ Fixture: { fixture } }] } })).toBe("Accepted");
    const white = { red: 100, green: 100, blue: 100 };
    const each = [[{ Colour: white }], [{ Script: "huesinglecolor.js" }, { ScriptColour: { at: 1, colour: white } }]];
    for (const [n, changes] of each.entries()) {
      await addFxOf(engine, SONG.title, { stack: 1, cue: 1, at: n + 1 }, ...changes);
      await clock.advance(SPAN_MS);
    }

    // From now on the clock of the page goes on by WINDOW_MS in each press, before the window sends the command.
    await page.evaluate((ms) => {
      const now = performance.now.bind(performance);
      let late = 0;
      performance.now = () => now() + late;
      for (const press of ["pointerdown", "click"]) document.addEventListener(press, () => { late += ms; }, { capture: true });
    }, WINDOW_MS);
    const from = Math.floor(await clock.now());
    loads.push(await chooseLog(shown, engine, "Metrics and traces"));
    expect(choicesOf(linesOf(only().text)), "Metrics writes no press and no MIDI message").toHaveLength(linesOf(only().text).length);
    const traces = await pressTwice();
    sameAsOff(metrics);
    sameAsOff(traces);
    expect(await send(engine, { SetName: { stack: 1, name: SONG_STACK } })).toBe("Accepted");
    // A window tells the time from its press in whole µs. The operator opens the song on the page.
    expect(await request(engine, { Pressed: { ago: 1500, request: { Send: { command: { SetMaster: { level: 255 } } } } } })).toBe("Accepted");
    await barOf(page).getByRole("button", { name: "Song", exact: true }).click();
    await page.getByRole("region", { name: "Song list", exact: true }).getByRole("listitem").click();
    await expect(page.getByLabel("Open song", { exact: true })).toContainText(SONG.title);
    await useLayout(page, "Show");
    // The fader 2 of the controller has the group master of a group with the title of the song. The operator moves it from 100% to 50%.
    for (const command of [{ AddGroupMaster: { group: SONG.title } }, { PutControl: { page: 1, cell: [2, 1] as [number, number], control: { GroupMaster: { group: SONG.title } } } }]) {
      expect(await send(engine, command)).toBe("Accepted");
    }
    controller.move(2, 127, 64);
    await expect(execute(page).getByRole("slider", { name: new RegExp(SONG.title) })).toHaveAttribute("aria-valuenow", "51");
    await clock.advance(SPAN_MS);
    const presses = (await projection(engine)).presses.filter(({ at }) => at >= from).reverse();
    // The view Delay has only the last presses. After them the operator sets the group master to 100% with its button in the bar, and removes the second FX.
    await barOf(page).getByRole("button", { name: `${SONG.title} 51%`, exact: true }).click();
    await expect(execute(page).getByRole("slider", { name: new RegExp(SONG.title) })).toHaveAttribute("aria-valuenow", "100");
    await inOptions(page, 1, async () => {
      const options = page.getByRole("region", { name: `Options of ${SONG_STACK}`, exact: true });
      await options.getByRole("group", { name: "Cue 1", exact: true }).getByRole("button", { name: /^FX\b/ }).click();
      // The page asks for the picture of the script again and again while its FX preview shows. The file has no press for it.
      await clock.advance(SPAN_MS / 10);
      await expect(options.getByRole("group", { name: "FX 2", exact: true }).getByRole("group", { name: "Load", exact: true }), "the script draws").toContainText("Missed 0 frames");
      await options.getByRole("button", { name: "Remove FX 2", exact: true }).click();
      await options.getByRole("button", { name: "Press again to remove FX 2", exact: true }).click();
      await expect(options.getByRole("group", { name: /^FX \d$/ })).toHaveCount(1);
    });
    await clock.advance(SPAN_MS);
    loads.push(await chooseLog(shown, engine, "Off"));

    const { text } = only();
    const lines = linesOf(text);
    expect(lines.map(({ n }) => n), "each line has its number").toEqual(lines.map((_, at) => at + 1));
    const session = (choice: string) => ({ session: { id: name.replace(".jsonl", ""), start: expect.any(Number), version: expect.stringMatching(/^\d+\.\d+\.\d+$/), choice } });
    const load = (at: number) => ({ load: { ...inLog(loads[at]), at: expect.any(Number), records_lost: 0, lines_lost: 0 } });
    expect(choicesOf(lines), "each choice writes the load that GET /load gives").toEqual([session("Metrics"), load(0), session("Traces"), load(1), load(2)]);
    expect(new Set(choicesOf(lines).flatMap(({ session }) => session?.start ?? [])).size, "one session has one start").toBe(1);

    const stopsAndStarts = (lines: LogLine[]) => pressesOf(lines).map(inUs).filter(({ act }) => ["Stop", "Start"].includes(act));
    expect(stopsAndStarts(lines), "each press has the times of its first frames at the outputs").toEqual([lineOf(traces.stopped, "Stop", "window", us(WINDOW_MS)), lineOf(traces.started, "Start", "controller", null)]);
    expect(pressesOf(lines).flatMap(({ act, ago }) => (ago === null ? [] : [{ act, ago }])), "each press of a window has its time in the window, in ns").toEqual([{ act: "Stop", ago: WINDOW_MS * 1e6 }, { act: "Grand Master", ago: 1_500_000 }, { act: "Open song", ago: WINDOW_MS * 1e6 }, { act: "Group master", ago: WINDOW_MS * 1e6 }, { act: "Cue stack", ago: WINDOW_MS * 1e6 }]);
    // The view Delay has 1 row for a press of a hand (DELAY-ONE-ROW). The file keeps each record: a held press, and a record at the time of the record before it, have no row of their own.
    const ofHands = pressesOf(lines).filter(({ act }) => act !== "Held press").filter(({ at }, n, all) => at !== all[n - 1]?.at);
    const inFile = ofHands.map(({ at, act, from, play }) => ({ at: Math.floor(at / 1e6), act, from, play }));
    expect(inFile.slice(0, -2).map(({ act: _, ...press }) => press), "the file has the presses of the view Delay").toEqual(presses.map(({ at, from, play }) => ({ at, from: from && from.kind, play })));
    expect(inFile.slice(-2), "then it has the press in the bar and the press on Remove FX").toEqual([{ at: expect.any(Number), act: "Group master", from: "window", play: null }, { at: expect.any(Number), act: "Cue stack", from: "window", play: { kind: "cuestack", number: 1 } }]);
    const heard = (message: number[]) => lines.flatMap(({ midi }) => midi?.MidiIn ?? []).filter((line) => String(line.message) === String(message)).map((line) => ({ ...line, at: logged(line.at) }));
    const press = [0x90, pad, 0x7f];
    expect(heard(press), "the message of the pad has the time of its press").toEqual([{ at: traces.started.at, input: 1, message: press, control: "Pad 1, 1", commands: [{ PressCell: { cell: 1, press: null } }], frame: expect.any(Number) }]);
    const move = [0xb0, 0x31, 64];
    expect(heard(move), "the message of the fader has the level, and not the name of the group").toEqual([{ at: expect.any(Number), input: 1, message: move, control: "Fader 2", commands: [{ SetGroupMaster: { group: null, level: 129 } }], frame: expect.any(Number) }]);

    const { id, version } = lines[0].session!;
    const words = [id, version, "Metrics", "Traces", ...pressesOf(lines).map(({ act }) => act), ...textsIn(presses.map(({ from, play }) => [from, play])), "Pad 1, 1", "Fader 2", "Pad 2, 1"];
    expect(textsIn(lines), `the file has no name of the show, for example ${SONG_STACK}, and no path`).toEqual([...new Set(words)].sort());
    expect(text, "no list is longer than a MIDI message, so there is no audio").not.toMatch(/(?:-?[\d.]+,){3}-?[\d.]/);

    await useLayout(page, "Show");
    controller.move(2, 64, 127);
    await expect(execute(page).getByRole("slider", { name: new RegExp(SONG.title) })).toHaveAttribute("aria-valuenow", "100");
    sameAsOff(await pressTwice());
    expect(only(), "at Off the file stays as it is").toEqual({ name, text });

    // The operator types the address of the collector. The desk refuses a text that is not http:// with a host and a port.
    await chooseLog(shown, engine, "Metrics and traces");
    const host = collector.address.replace("http://", "");
    for (const wrong of [host, `https://${host}`, `${collector.address}/v1/traces`, collector.address.replace("127.0.0.1", "127.000.000.001")]) {
      await typeCollector(shown, wrong);
      await expect(collectorField(shown), `${wrong} is not an address of a collector`).toHaveAttribute("aria-invalid", "true");
      await expect(collectorField(shown), "the field has the reason").toHaveAccessibleDescription(/\w/);
    }
    expect(collector.connections(), "the engine used no network before the operator selected a collector").toBe(0);
    await typeCollector(shown, collector.address);
    await expectCollector(shown, "answers");
    const lastLoad = () => linesOf(only().text).filter(({ load }) => load).at(-1)!;
    const selected = lastLoad();
    expect(placesOfFx(metricsOf(selected.load)), "the file has the load of the FX that still runs").toEqual(["1"]);
    await afterEmitted(collector.heard, "request", collector.metrics, "the metrics are the numbers of the load in the file").toEqual(Object.fromEntries(metricsOf(selected.load)));

    sameAsOff(await pressTwice());
    await afterEmitted(collector.heard, "request", collector.spans, "the way of each press to 2 outputs: the stop on the page, the start with the pad, and 2 times that the pad is held or not").toHaveLength(4 * 5);
    // The operator makes no other choice. In each 10 s the file and the collector get the load of that time, here at the next question.
    await clock.advance(STEP_MS);
    await projection(engine);
    const taken = pressesTaken(metricsOf(await loadOf(engine)));
    expect(taken).not.toEqual(pressesTaken(metricsOf(selected.load)));
    await afterFile(join(folder, name), () => pressesTaken(metricsOf(lastLoad().load)), "the file has the load with the last presses").toEqual(taken);
    await afterEmitted(collector.heard, "request", () => pressesTaken(Object.entries(collector.metrics())), "the collector has the load with the last presses").toEqual(taken);
    await chooseLog(shown, engine, "Off");
    const connections = collector.connections();
    const steps = linesOf(only().text).flatMap(({ n, press }) => (press && n > selected.n ? stepsOf(id, n, press) : []));
    expect(steps.filter(({ parent }) => parent === null).map(({ name }) => name)).toEqual(["Stop", "Start", "Held press", "Held press"]);
    expect(inOrder(gotSteps(collector, lines[0].session!.start)), "the spans have the times of the file").toEqual(inOrder(steps));
    expect(collector.resources(), "the collector knows the session, and not the computer").toEqual([{ "service.name": "bossylights", "session.id": id }]);
    expect(collector.headers()).toEqual(["connection", "content-length", "content-type", "host"]);
    expect(collector.text(), "a request has no name of the show and no path").not.toMatch(new RegExp(["/", "\\.bossylights", "UV wash", "Cue stack", SONG.title, SONG.hash].join("|")));

    // At Off nothing goes over the network, although the session keeps the address. Then the collector goes while the operator works.
    sameAsOff(await pressTwice());
    expect(collector.connections(), "at Off the engine uses no network").toBe(connections);
    await chooseLog(shown, engine, "Metrics and traces");
    await expect(collectorField(shown)).toHaveValue(collector.address);
    await collector.close();
    const lost = await pressTwice();
    sameAsOff(lost);
    await openLog(shown);
    await expectCollector(shown, "no answer");

    // VISUALIZER-LIVE: while the Visualizer shows, the load has its frame rate and its frame time in 2D or in 3D. It has them also while the session log is at Off. A Visualizer that does not show gives none.
    const drawnIn = async (layout: "Show" | "Stage" | "Patch") => {
      await useLayout(page, layout);
      await clock.advance(2 * SPAN_MS);
      await settled(page);
      return ((await loadOf(engine)) as { visualizer?: unknown }).visualizer;
    };
    const none = { two_d: [], three_d: [] };
    expect(await drawnIn("Show"), "the load has the numbers of the Visualizer in 2D").toEqual({ ...none, two_d: [{ frames_per_second: expect.anything(), frame_time: expect.anything() }] });
    expect(await drawnIn("Stage"), "the load has the numbers of the Visualizer in 3D").toEqual({ ...none, three_d: [{ frames_per_second: expect.anything(), frame_time: expect.anything() }] });
    expect(await drawnIn("Patch"), "a Visualizer that does not show has no numbers").toEqual(none);
    await chooseLog(shown, engine, "Off");
    expect(await drawnIn("Show"), "at Off the Visualizer has its numbers too").toEqual({ ...none, two_d: [{ frames_per_second: expect.anything(), frame_time: expect.anything() }] });
    expect(stopsAndStarts(linesOf(only().text)).slice(-2), "the file has the presses that the collector did not get").toEqual([lineOf(lost.stopped, "Stop", "window", us(WINDOW_MS)), lineOf(lost.started, "Start", "controller", null)]);
  });
});

// SONG-PRESS-WAY: Play and PERFORM are presses on the Song, so the way of each one in the view Delay goes from Presses to the Song with no gap.
test.describe(() => {
  // The Mover is on the DMX USB Pro and LED Matrix line 1 on the DDP output, so the last output that takes a press has a light of the song.
  const values = { intensity: 100, colour: null, colour_palette: null, position: null, position_palette: null, gobos: [null, null, null] };
  const cue = { entries: [{ light: 1, count: 3, values }, { light: 18, count: 80, values: { ...values, colour: { red: 100, green: 100, blue: 100 } } }], fade_in: 0, hold: 0, note: "" };
  test.use({ extra: { songs: [SONG], song_shows: [{ song: SONG.hash, cues: [{ time: 0, cue }] }] } });
  test("Play and PERFORM in the part Open song: the view Delay shows the way of each press from the desk window through the Song to a light of the song", { tag: ["@ENGINE-VIEW", "@SMALL-REST", "@SONG-PRESS-WAY"] }, async ({ page, engine, clock, devices }) => {
    await openDesk({ page, engine });
    const songLayout = barOf(page).getByRole("button", { name: "Song", exact: true });
    await songLayout.click();
    await page.getByRole("region", { name: "Song list", exact: true }).getByRole("listitem").click();
    for (const name of ["Play", "PERFORM"]) {
      await songLayout.click();
      const button = page.getByLabel("Open song", { exact: true }).getByRole("button", { name, exact: true });
      await button.click();
      await expect(button).toHaveAttribute("aria-pressed", "true");
      await clock.advance(SPAN_MS);
      const shown = await showEngine(page);
      await choose(shown, "Delay");
      const [{ output }] = (await projection(engine)).presses;
      const last = output!.part.kind === "output" && output!.part.number === USB_OUTPUT ? ["DMX USB Pro", "Mover"] : [`DDP to ${devices.strips.address}`, "LED Matrix line 1"];
      await expectWay(shown, ["Desk window", "Presses", "Song", "Engine frame", ...last]);
    }
  });
});

/** How many session logs the folder keeps. */
const KEPT_LOGS = 10;

withLogs("A session log shows what went wrong, and each start of the engine begins at Off with no collector: the file names the output that did not take a press and counts the lost records, a folder that the engine cannot use gives a reason, and the folder keeps the last 10 logs", { tag: ["@ENGINE-VIEW", "@SESSION-LOG"] }, async ({ page, engine, own, sessionLogs, collector, clock, show, devices, frames }) => {
  const folder = sessionLogs!;
  await light({ page, engine, show });
  const shown = await showEngine(page);
  await chooseLog(shown, engine, "Metrics and traces");
  await typeCollector(shown, collector.address);
  await expectCollector(shown, "answers");

  // The computer of the collector goes to sleep: it takes a request and gives no answer. The operator selects Off and removes the address. No press waits for the collector, and the second press does not undo the first one.
  collector.hold();
  await afterEmitted(collector.heard, "request", collector.held, "the engine waits for the collector").toBe(1);
  await logChoice(shown).getByRole("button", { name: "Off", exact: true }).click();
  await typeCollector(shown, "");
  await settled(page);
  expect(collector.held(), "the engine answered the 2 presses while the collector had its request").toBe(1);
  await expectChoice(shown, "Off");
  await expectCollector(shown, "none in this session");
  const asked = collector.connections();
  collector.answer();
  await typeCollector(shown, collector.address);
  await settled(page);
  await expectChoice(shown, "Off");
  expect(collector.connections(), "at Off no request goes out").toBe(asked);
  await chooseLog(shown, engine, "Metrics and traces");
  await expectCollector(shown, "answers");

  // The operator pulls the DMX cable and stops Cue stack 1. Then nobody asks until the ring of the records is full.
  await devices.usb.unplug();
  await clock.advance(SPAN_MS, USB_GONE);
  const at = us(await clock.now(USB_GONE));
  const strips = () => frames().filter(({ device }) => device === devices.strips.name);
  const before = strips().length;
  await toggle(page, 1, false);
  await clock.advance(12 * STEP_MS, USB_GONE);
  const load = await chooseLog(shown, engine, "Off");
  const [first, ...others] = logsIn(folder);
  expect(others, "one file for the session").toEqual([]);
  const text = readFileSync(join(folder, first), "utf8");
  const { lost } = await projection(engine);
  expect(lost).toBeGreaterThan(0);
  expect(choicesOf(linesOf(text)).at(-1), "the last load counts the lost records, and no span is lost").toEqual({ load: { ...load, at: expect.any(Number), records_lost: lost, lines_lost: 0, spans: { waiting: expect.any(Number), lost: 0 } } });
  const stops = pressesOf(linesOf(text)).map(inUs).filter(({ act }) => act === "Stop").map(({ at, outputs, waits }) => ({ at, outputs, waits }));
  expect(stops, "the DMX USB Pro did not take the press").toEqual([{ at, outputs: [{ output: DDP_OUTPUT, at: us(strips()[before].t!) }], waits: [USB_OUTPUT] }]);

  // The next start of the engine is another session.
  await own.end();
  const connections = collector.connections();
  await own.startAgain();
  await expect(page.getByTestId("status")).toHaveText("disconnected");
  await page.clock.runFor(RETRY_MS);
  await expect(page.getByTestId("status")).toHaveText("connected");
  await openLog(shown);
  await expectChoice(shown, "Off");
  await expect(collectorField(shown), "the new session has no collector").toHaveValue("");
  await toggle(page, 1, true);
  await clock.advance(SPAN_MS, USB_GONE);
  expect(logsIn(folder), "the new session has no file").toEqual([first]);

  // The folder has 10 older logs and a file of the operator. In place of the folder there is a file, so the engine cannot write a log.
  const older = Array.from({ length: KEPT_LOGS }, (_, day) => `${String(day).padStart(16, "0")}.jsonl`);
  for (const [day, name] of ["notes.txt", ...older].entries()) {
    writeFileSync(join(folder, name), "{}\n");
    utimesSync(join(folder, name), new Date(2020, 0, day + 1), new Date(2020, 0, day + 1));
  }
  const away = `${folder}-away`;
  renameSync(folder, away);
  writeFileSync(folder, "");
  await openLog(shown);
  const refusal = shown.view.getByRole("alert");
  await expectStill(page, async () => {
    await logChoice(shown).getByRole("button", { name: "Metrics", exact: true }).click();
    await expect(refusal, "the desk says why there is no log").toHaveText(/\w/);
    await expectChoice(shown, "Off");
  }, "the engine cannot write a session log");
  rmSync(folder);
  renameSync(away, folder);

  await chooseLog(shown, engine, "Metrics");
  await expect(refusal).toHaveCount(0);
  const kept = logsIn(folder);
  const added = kept.filter((name) => ![first, "notes.txt", ...older].includes(name));
  expect(added, "the new session has its own file").toEqual([expect.stringMatching(/^[0-9a-f]{16}\.jsonl$/)]);
  expect(kept, "the oldest logs go, and no other file").toEqual([...added, first, "notes.txt", ...older.slice(2)].sort());
  expect(readFileSync(join(folder, first), "utf8"), "the log of the first session stays as it is").toBe(text);
  expect(collector.connections(), "the new session used no network, also with Metrics").toBe(connections);
});

withLogs.describe("with a disk that gets full", () => {
  /** The largest file that the disk takes, in KiB. The show file is smaller. */
  const LARGEST = 1024;
  // In virtual time the engine reads what the disk says only at a question. With the real-time clock it reads it also while nobody asks.
  // Cue stack 2 changes the Mover, so both the outputs and the window go on.
  withLogs.use({ clockMode: "real", largestFile: LARGEST, extra: MOVER });
  withLogs("The disk refuses the file while the session log runs: the choice goes to Off by itself, the tab says why, the collector gets nothing more, and both outputs send the same values. When the disk has room again, the operator starts the log again", { tag: ["@ENGINE-VIEW", "@SESSION-LOG", "@SMALL-REST", "@SESSION-LOG-DISK"] }, async ({ page, engine, sessionLogs, collector, show, midi, devices, frames, spanOf }) => {
    const folder = sessionLogs!;
    expect(await send(engine, { StartStack: { stack: 2 } })).toMatchObject({ Started: { play: {} } });
    await light({ page, engine, show });
    const shown = await showEngine(page);
    const controller = await midi.plug();
    await openLog(shown);
    await typeCollector(shown, collector.address);
    await chooseLog(shown, engine, "Metrics and traces");
    await expectCollector(shown, "answers");
    await chooseLog(shown, engine, "Off");
    const { name, text: first } = onlyLog(folder);
    const file = join(folder, name);
    const fact = shown.view.locator("dt").filter({ hasText: /^File$/ }).locator("xpath=following-sibling::dd[1]");
    const reason = "The disk refused the file, so the session log stopped.";
    await expect(fact).toHaveText(file);

    // The disk has room for the next choice and for some lines more. A pad with no cue stack changes no light, and each press on it is a line.
    const filler = (room: string) => `${JSON.stringify({ n: 0, room })}\n`;
    const free = LARGEST * 1024 - first.length - 2 * first.length;
    appendFileSync(file, filler("x".repeat(free - filler("").length)));
    await chooseLog(shown, engine, "Metrics and traces");
    await expect(fact, "the disk takes the lines of the choice").toHaveText(file);

    const usb = () => frames().filter(({ device }) => device === devices.usb.name);
    const strips = () => frames().filter(({ device }) => device === devices.strips.name);
    const span = await spanOf(async () => {
      for (let press = 0; press < 200; press += 1) controller.tap(padAt(8, 8));
      // The watch of the folder of the show runs since the first record, so it has the change in the folder of the logs.
      await afterFolder(dirname(show), () => statSync(file).size, "the file has no more room").toBe(LARGEST * 1024);
      await expectChoice(shown, "Off");
      await expect(fact, "the tab says why the log is off").toContainText(reason);
      await expect(fact).toContainText(file);
      const before = [usb().length, strips().length];
      await afterFrames(frames.log, () => new Set(usb().slice(before[0]).map(({ channels }) => channels[5])), "the DMX USB Pro gets both cues of Cue stack 2").toEqual(new Set([51, 255]));
      await afterFrames(frames.log, () => strips().length, "the LED Matrix gets its frames").toBeGreaterThan(before[1]);
    });
    expect(valuesOf(span), "both outputs send only the values from before").toEqual({ usb: [moverAt(255), moverAt(51)], strips: [RED_LINE] });
    const full = readFileSync(file, "utf8");
    const lines = linesOf(full.slice(0, full.lastIndexOf("\n"))).map(({ n }) => n);
    const numbers = lines.filter((n) => n > 0);
    expect(numbers, "each line is whole up to the last one").toEqual(numbers.map((_, at) => at + 1));

    // The log is off: a press sends nothing to the collector.
    await settled(page);
    const asked = collector.connections();
    for (const [on, value] of [[false, 0], [true, 255]] as const) {
      await toggle(page, 1, on);
      await afterFrames(frames.log, () => usb().at(-1)!.channels[26], `the UV wash after Cue stack 1 is ${on ? "on" : "off"}`).toBe(value);
    }
    expect(collector.connections(), "at Off no request goes out").toBe(asked);

    // The engine cannot write the file at all, as a file is in place of the folder: the choice stays Off with its reason. Then the folder can come back.
    rmSync(folder, { recursive: true });
    writeFileSync(folder, "");
    await openLog(shown);
    await logChoice(shown).getByRole("button", { name: "Metrics", exact: true }).click();
    await expect(shown.view.getByRole("alert"), "the desk says why there is no log").toHaveText(/\w/);
    await expectChoice(shown, "Off");
    await expect(fact).toContainText(reason);
    rmSync(folder);
    await chooseLog(shown, engine, "Metrics");
    await expect(fact, "the disk takes the file again").toHaveText(file);
    await expect(shown.view.getByRole("alert")).toHaveCount(0);
    // The choice writes 1 load, and the engine writes one more each 10 s of the real-time clock.
    const kinds = linesOf(onlyLog(folder).text).map(({ session, load }) => (session ? session.choice : load && "load"));
    expect(kinds.filter((kind, at) => at < 2 || kind !== "load"), "the file has the new choice").toEqual(["Metrics", "load"]);
  });
});

/** The 4 cue stacks of the size test, each with 4 cues: the Mover, the UV wash, the Ball and LED Matrix line 1. Each one has another Hold. */
const PLAYING: Array<[light: number, count: number]> = [[1, 3], [5, 1], [6, 11], [18, 80]];
const chaseOf = (look: number, light: number, count: number) => stackOf(look, ...[100, 20, 60, 40].map((intensity) => cue(light, count, intensity, 0.1 * (1 + (look % 4)))));
const FIXTURES = 100;
const CUE_STACKS = 250;

/** The show `rig` with the 4 cue stacks. A large show also has more fixtures, up to FIXTURES, on the free channels of universe 1, and more cue stacks, up to CUE_STACKS: these are 1000 cues. The group Pars has these fixtures, and the group Rig before it has each fixture: a light shows in its smallest group (RIG-VARIETY). */
function sizedShow(rig: { patch: Array<{ fixture: number; mode: string }> }, large: boolean) {
  const { mode } = rig.patch.find(({ fixture }) => fixture === 3)!;
  const [channels, address, light] = [4, 88, 338];
  const more = large ? FIXTURES - rig.patch.length : 0;
  const stacks = PLAYING.flatMap(([light, count], at) => chaseOf(at + 1, light, count));
  if (large) for (let look = PLAYING.length + 1; look <= CUE_STACKS; look += 1) stacks.push(...chaseOf(look, light + (look % more), 1));
  const pars = Array.from({ length: more }, (_, at) => ({ fixture: rig.patch.length + at + 1, name: `Par ${at + 1}`, mode, at: { universe: 1, address: address + channels * at }, first: light + at }));
  return {
    ...rig,
    patch: [...rig.patch, ...pars],
    groups: large ? [["Rig", [...rig.patch, ...pars]] as const, ["Pars", pars] as const].map(([name, members]) => ({ name, members: members.map(({ fixture }) => ({ Fixture: { fixture } })) })) : [],
    looks: stacks,
  };
}

/**
 * The picture of the large show, with the DMX USB Pro `usb`: the Pars show as their group until the cable is out, and only the cue stacks that run show, with the number of the others.
 * No control of the timeline moves, and each part that stays keeps its place, when a cue stack starts and when the fault opens the group.
 */
async function largePicture({ view, graph, button }: Shown, engine: string, clock: Clock, usb: Widget) {
  const part = (name: string) => graph.getByRole("button", { name: new RegExp(`^${name}\\b`) });
  const expectStacks = async (running: number) => {
    await expect(part("Cue stack"), "the cue stacks that run").toHaveCount(running);
    await expect(view.getByText(`Other cue stacks: ${CUE_STACKS - running}`, { exact: true })).toHaveCount(1);
  };
  const placesOf = (names: string[]) => Promise.all([...names.map(part), ...["Live", "30 s", "2 min", "All parts"].map(button)].map(boxOf));
  const pars = FIXTURES - LIGHTS.length;
  const playing = ["Programmer", ...PLAYING.map((_, at) => `Cue stack ${at + 1}`)];

  await expectStacks(PLAYING.length);
  await expect(part("Pars")).toHaveText(new RegExp(`^Pars\\s*${pars} lights$`));
  await expect(part("Par"), "a light of a group shows as the group").toHaveCount(0);
  await expect(part("Rig"), "a light of 2 groups shows as the smaller one").toHaveText(new RegExp(`^Rig\\s*${LIGHTS.length} lights$`));
  const still = await placesOf(playing);
  expect(await send(engine, { StartStack: { stack: PLAYING.length + 1 } })).toMatchObject({ Started: { play: {} } });
  await clock.advance(SPAN_MS);
  await expectStacks(PLAYING.length + 1);
  expect(await placesOf(playing), "nothing moves when a cue stack starts").toEqual(still);

  const controls = await placesOf([]);
  await usb.unplug();
  await clock.advance(SPAN_MS, USB_GONE);
  await expect(part("Par"), "the group opens to the fixtures with a finding").toHaveCount(pars);
  await expect(part("Pars"), "no light of the group is left").toHaveCount(0);
  await expect(graph.locator('path[data-from="DMX USB Pro"][data-level="light"]')).toHaveCount(DMX_LIGHTS.length + pars);
  expect(await placesOf([]), "the timeline does not move when a group opens").toEqual(controls);
}

test("A show with 100 fixtures and 1000 cues against the garage rig, with the same 4 cue stacks: the engine writes as many records, a question reads as many, and both outputs get the same frames with the view Engine closed, with the view open, and with a question each 0.1 s. The picture shows a group as one part until its lights have a finding, and only the cue stacks that run", { tag: ["@ENGINE-VIEW", "@ENGINE-RECORDS", "@ENGINE-PROJECTION", "@ENGINE-GRAPH"] }, async ({ page, show, reopen, frames, devices }, testInfo) => {
  test.slow();
  const QUESTION_MS = 100;
  const rig = JSON.parse(readFileSync(show, "utf8"));
  const [small, large] = [false, true].map((large) => sizedShow(rig, large));
  expect({ fixtures: large.patch.length, cues: large.looks.length }).toEqual({ fixtures: FIXTURES, cues: 4 * CUE_STACKS });

  let runs = 0;
  /** The 4 cue stacks play in a new engine with its own copy of `show`. It gives each frame of both devices in the next 4 s, and what all questions in this time read. `open` runs first, `then` runs after the 4 s, and `often` asks each 0.1 s. */
  const run = async (show: object, { open, then, often = false }: { open?: (engine: string) => Promise<void>; then?: (engine: string, clock: Clock) => Promise<void>; often?: boolean } = {}) => {
    const file = testInfo.outputPath(`run-${(runs += 1)}.bossylights`);
    writeFileSync(file, JSON.stringify(show));
    const { engine, clock } = await reopen(file);
    await open?.(engine);
    for (let look = 1; look <= PLAYING.length; look += 1) expect(await send(engine, { StartStack: { stack: look } })).toMatchObject({ Started: { play: {} } });
    await clock.advance(SPAN_MS);
    const from = await clock.now();
    const first = frames().length;
    await projection(engine);
    const read = { records: 0, steps: 0 };
    for (let at = QUESTION_MS; at <= 2 * SPAN_MS; at += QUESTION_MS) {
      await clock.advance(QUESTION_MS);
      if (!often && at < 2 * SPAN_MS) continue;
      const answer = await projection(engine);
      expect({ incidents: answer.incidents, lost: answer.lost }).toEqual({ incidents: [], lost: 0 });
      read.records += answer.read.records;
      read.steps += answer.read.steps;
    }
    const sent = (name: string) => frames().slice(first).filter(({ device }) => device === name).map(({ t, channels }) => ({ after: Math.round(t! - from), values: lit(channels) }));
    const got = { read, usb: sent(devices.usb.name), strips: sent(devices.strips.name) };
    await then?.(engine, clock);
    return got;
  };

  const garage = await run(small);
  expect(new Set(garage.usb.map(({ values }) => JSON.stringify(values))).size, "the cue stacks change the DMX values").toBeGreaterThan(4);
  const closed = await run(large);
  expect({ usb: closed.usb, strips: closed.strips }, "the frames of the large show").toEqual({ usb: garage.usb, strips: garage.strips });
  expect(garage.read.records, "each running cue stack has a record in each engine frame").toBeGreaterThan(PLAYING.length * (garage.usb.length + garage.strips.length));
  expect(closed.read, "the records and the steps of the large show").toEqual(garage.read);
  const asked = await run(large, { often: true });
  expect(asked, "a question each 0.1 s").toEqual(closed);
  let shown: Shown;
  const watched = await run(large, {
    open: async (engine) => {
      await page.goto(`/?engine=ws://${engine}/api`);
      await expect(page.getByTestId("status")).toHaveText("connected");
      shown = await showEngine(page);
    },
    then: (engine, clock) => largePicture(shown, engine, clock, devices.usb),
  });
  expect({ usb: watched.usb, strips: watched.strips }, "the frames with the view Engine open").toEqual({ usb: closed.usb, strips: closed.strips });
});

test.describe("with the real-time clock", () => {
  // In virtual time the engine takes its records only at a question. With the real-time clock its thread takes them also while nobody asks.
  const STACKS = 30;
  test.use({ clockMode: "real", extra: { looks: Array.from({ length: STACKS }, (_, at) => chaseOf(at + 1, 18 + at, 1)).flat() } });
  test("Windows tell the engine about each picture that they draw, and nobody asks: the engine loses no record, also after more records than a ring has room for, so the view Engine that opens later knows the whole time", { tag: ["@ENGINE-VIEW", "@ENGINE-RECORDS"] }, async ({ page, engine, devices: { usb } }) => {
    /** The records that wait in the ring at most (`crates/engine/src/records.rs`). */
    const ROOM = 16_384;
    /** In each 100 frames of the DMX USB Pro the engine writes about 8000 records: one for each cue stack in each engine frame. */
    const FRAMES = 500;
    const DMX = 6;
    for (let look = 1; look <= STACKS; look += 1) expect(await send(engine, { StartStack: { stack: look } })).toMatchObject({ Started: { play: {} } });
    const windows = new WebSocket(`ws://${engine}/api`);
    windows.onopen = () => windows.send('"Subscribe"');
    windows.onmessage = ({ data }) => {
      const told: { Changed?: { at: number } } | string = JSON.parse(String(data));
      if (typeof told === "object" && told.Changed) windows.send(JSON.stringify({ Drew: { at: told.Changed.at } }));
    };
    await afterEmitted(usb.messages, "message", () => usb.count(DMX), "the DMX USB Pro gets its frames").toBeGreaterThan(usb.count(DMX) + FRAMES);
    const { lost, read } = await projection(engine);
    windows.close();
    expect(lost, "the engine takes its records while the windows tell it that they draw").toBe(0);
    expect(read.records, "the first question has more records than the ring has room for").toBeGreaterThan(ROOM);
    await page.goto(`/?engine=ws://${engine}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");
    const { view } = await showEngine(page);
    await expect(view.getByText(/Records lost/), "no record is lost").toHaveCount(0);
  });
});
