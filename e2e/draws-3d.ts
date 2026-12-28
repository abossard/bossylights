// The 3D picture of the Visualizer as the operator sees it, and when the window draws it (VISUALIZER-LIVE).
import { type BrowserContext, expect, type Locator, type Page } from "@playwright/test";
import { query, request, send } from "./api";
import { boxOf, pixelsAt } from "./layout";
import { fitted, settled } from "./settled";

type Own = { draws3d: { calls: number; frames: Set<number> } };

/** Counts, in each document that `pages` opens from now, the calls that draw in 3D. A context also counts for the windows that its pages open. Call it before the page opens. */
export const countDraws = (pages: Page | BrowserContext) =>
  pages.addInitScript(() => {
    const draws: Own["draws3d"] = { calls: 0, frames: new Set() };
    (window as unknown as Own).draws3d = draws;
    for (const context of [WebGLRenderingContext, WebGL2RenderingContext]) {
      const calls = context.prototype as unknown as Record<string, (...args: unknown[]) => unknown>;
      for (const name of ["clear", "drawArrays", "drawElements", "drawArraysInstanced", "drawElementsInstanced"]) {
        const call = calls[name];
        if (!call) continue;
        calls[name] = function (...args) {
          draws.calls += 1;
          draws.frames.add(performance.now());
          return call.apply(this, args);
        };
      }
    }
  });

/** How many calls drew in 3D since the document opened, and in how many frames of the page. The time of the page moves only when the test moves it, so the frames are the same on each computer. */
export const drawsOf = (page: Page): Promise<{ calls: number; frames: number }> => page.evaluate(() => {
  const { calls, frames } = (window as unknown as Own).draws3d;
  return { calls, frames: frames.size };
});

/** The canvas of the Visualizer `view` in 3D. It shows when the 3D part is loaded. */
export const canvasOf3D = (view: Locator) => view.getByRole("img", { name: "3D", exact: true });

/** The distance in px between 2 points that the test reads of the 3D picture. */
const STEP = 5;

/** The colours of the 3D picture, at points that are `step` px apart, from a screenshot of the window. */
export async function pictureOf(canvas: Locator, step = STEP) {
  const { x, y, width, height } = await boxOf(canvas);
  const along = (from: number, length: number) => Array.from({ length: Math.floor(length / step) }, (_, at) => Math.floor(from + at * step + step / 2));
  return pixelsAt(canvas.page(), along(y, height).flatMap((top) => along(x, width).map((left): [number, number] => [left, top])));
}

export const isRed = ([red, green, blue]: number[]) => red > 60 && red > 2 * green && red > 2 * blue;
/** A point of the 3D picture that has more light than in the dark picture: its column and its row in the points that the test reads, its colour, and how much brighter it is. */
export type Lit = { x: number; y: number; red: number; green: number; blue: number; more: number };

/** The points of `picture`, on `canvas`, that have more light than in the picture `dark` of the same look. */
export async function litOn(canvas: Locator, picture: Awaited<ReturnType<typeof pictureOf>>, dark: typeof picture): Promise<Lit[]> {
  const across = Math.floor((await boxOf(canvas)).width / STEP);
  return picture.flatMap(([red, green, blue], at) => {
    const more = red + green + blue - dark[at][0] - dark[at][1] - dark[at][2];
    return more > 6 ? [{ x: at % across, y: Math.floor(at / across), red, green, blue, more }] : [];
  });
}

/** The part of the light that is between dark and bright: of the points of each row from a tenth of its brightest one, the ones below three fifths of it. A soft edge has more of them. */
export function betweenShare(lit: Lit[]): number {
  let [between, all] = [0, 0];
  for (const y of new Set(lit.map((each) => each.y))) {
    const row = lit.filter((each) => each.y === y);
    const brightest = Math.max(...row.map(({ more }) => more));
    const seen = row.filter(({ more }) => more >= brightest / 10);
    between += seen.filter(({ more }) => more < 0.6 * brightest).length;
    all += seen.length;
  }
  return between / all;
}

/** How many separate places the light has far from its lens, which is at its brightest points: farther than the half of the way to its farthest point. A place with fewer than 3 points does not count. */
export function farPlaces(lit: Lit[]): number {
  const brightest = Math.max(...lit.map(({ more }) => more));
  const source = lit.filter(({ more }) => more >= 0.9 * brightest);
  const [x, y] = (["x", "y"] as const).map((axis) => source.reduce((sum, each) => sum + each[axis], 0) / source.length);
  const away = (each: Lit) => Math.hypot(each.x - x, each.y - y);
  const reach = Math.max(...lit.map(away));
  const left = new Map(lit.filter((each) => away(each) > reach / 2).map((each) => [`${each.x} ${each.y}`, each]));
  let places = 0;
  for (const [key, first] of left) {
    left.delete(key);
    const place = [first];
    for (const each of place)
      for (const dx of [-1, 0, 1])
        for (const dy of [-1, 0, 1]) {
          const next = left.get(`${each.x + dx} ${each.y + dy}`);
          if (next && left.delete(`${next.x} ${next.y}`)) place.push(next);
        }
    if (place.length >= 3) places += 1;
  }
  return places;
}

/** How many points of the 3D picture are red. */
export const redOf = (picture: Awaited<ReturnType<typeof pictureOf>>) => picture.filter(isRed).length;

/** Where the points of `picture` that are as `is` says are in the window, in px. `picture` has points that are `step` px apart, and `canvas` has the size that it had for it. */
export async function pointsIn(canvas: Locator, picture: Awaited<ReturnType<typeof pictureOf>>, is: (colour: (typeof picture)[number], at: number) => boolean, step = STEP) {
  const { x, y, width } = await boxOf(canvas);
  const across = Math.floor(width / step);
  return picture.flatMap((colour, at): Array<[number, number]> => (is(colour, at) ? [[x + (at % across) * step + step / 2, y + Math.floor(at / across) * step + step / 2]] : []));
}

/** The page time in which the window draws a new light in 3D, with room: it draws at most each 33 ms. */
export const DRAWN_MS = 100;

/** Waits until the window has the light of the last frame, and moves the time of the page until the window has drawn it, then checks that the 3D picture on `canvas` is as `holds` says, and gives the picture. */
export async function drawnAs(canvas: Locator, what: string, holds: (picture: Awaited<ReturnType<typeof pictureOf>>) => boolean, step = STEP) {
  const page = canvas.page();
  await settled(page);
  await page.clock.runFor(DRAWN_MS);
  const picture = await pictureOf(canvas, step);
  expect(holds(picture), `the 3D picture shows ${what}: ${redOf(picture)} of ${picture.length} points are red`).toBe(true);
  return picture;
}

/** The button Edit room of the Visualizer `view`. */
export const editRoomOf = (view: Locator) => view.getByRole("button", { name: "Edit room", exact: true });

/** The field `name` of the Visualizer `view`, for example X or Angle X. The fields are there while Edit room is on. */
export const roomFieldOf = (view: Locator, name: string) => view.getByRole("textbox", { name, exact: true });
export const placeXOf = (view: Locator) => roomFieldOf(view, "X");

/** The button `name` of the Visualizer `view`, for example Front or Hang. */
export const roomButtonOf = (view: Locator, name: string) => view.getByRole("button", { name, exact: true });

/** The operator presses the button `name` of the Visualizer `view`. */
export async function pressIn(view: Locator, name: string) {
  await expect(roomButtonOf(view, name), `the Visualizer has the button ${name}`).toBeVisible();
  await roomButtonOf(view, name).click();
}

/** The operator turns Edit room on in the Visualizer `view`, which shows in 3D. A Visualizer that was hidden has it off. */
export async function editRoom(view: Locator) {
  await expect(editRoomOf(view)).toHaveAttribute("aria-pressed", "false");
  await editRoomOf(view).click();
  await expect(editRoomOf(view)).toHaveAttribute("aria-pressed", "true");
}

/** The operator types `text` in the field `name` and presses Enter. The field then shows `shows`. */
export async function typeIn(view: Locator, name: string, text: string, shows: string) {
  const field = roomFieldOf(view, name);
  await expect(field, `the Visualizer has the field ${name}`).toBeVisible();
  await field.fill(text);
  await field.press("Enter");
  await expect(field, `${name} after ${text} and Enter`).toHaveValue(shows);
}
export const typeX = (view: Locator, text: string, shows: string) => typeIn(view, "X", text, shows);

/** The operator presses `keys` one after the other where the focus is, for example `M X -25cm Enter`. A space only divides them. */
export async function pressKeys(page: Page, keys: string) {
  for (const word of keys.split(" ")) for (const key of /^(Enter|Escape|Backspace)$/.test(word) ? [word] : word.toLowerCase()) await page.keyboard.press(key);
  await settled(page);
}

/** The distance in px between 2 points at which the test reads the edge of a selected fixture. */
export const EDGE_PX = 2;

/** Where the edge of the selected fixtures is in the 3D picture: its middle, its width and its height in px of the window, and its points. `toggle` takes the selection away, and brings it back at the second call. */
export async function edgeOf(canvas: Locator, toggle: () => Promise<unknown>) {
  const selected = await drawnAs(canvas, "the selected fixtures", () => true, EDGE_PX);
  await toggle();
  const free = await drawnAs(canvas, "the same fixtures with no edge", (picture) => String(picture) !== String(selected), EDGE_PX);
  await toggle();
  const points = await pointsIn(canvas, free, (colour, at) => String(colour) !== String(selected[at]), EDGE_PX);
  const span = (all: number[]) => [Math.min(...all), Math.max(...all)];
  const [[left, right], [top, bottom]] = [span(points.map(([x]) => x)), span(points.map(([, y]) => y))];
  return { points, left, top, x: (left + right) / 2, y: (top + bottom) / 2, wide: right - left, high: bottom - top };
}

/** The field `name` in the group `group` of the Visualizer `view`, for example Height in Room or in Booth 1. */
export const fieldIn = (view: Locator, group: string, name: string) => view.getByRole("group", { name: group, exact: true }).getByRole("textbox", { name, exact: true });

/** The operator types each text of `texts` in its field of the group `group` and presses Enter. The field then shows the second text. */
export async function typeAll(view: Locator, group: string, texts: Record<string, [text: string, shows: string]>) {
  for (const [name, [text, shows]] of Object.entries(texts)) {
    const field = fieldIn(view, group, name);
    await expect(field, `the group ${group} has the field ${name}`).toBeVisible();
    await field.fill(text);
    await field.press("Enter");
    await expect(field, `${group}, ${name} after ${text} and Enter`).toHaveValue(shows);
  }
}

/** How much more red than green a point is: weak red light over the dark room or over a grey body counts too. */
const redness = ([red, green, blue]: number[]) => Math.max(0, red - Math.max(green, blue));

/** All red light of `picture`. */
export const rednessOf = (picture: Awaited<ReturnType<typeof pictureOf>>) => picture.reduce((sum, colour) => sum + redness(colour), 0);

/** Where red light is in the 3D picture, in px of the window, also where it is weak. */
export const redLight = async (canvas: Locator) => pointsIn(canvas, await drawnAs(canvas, "the red light", () => true, EDGE_PX), (colour) => redness(colour) > 20, EDGE_PX);

/** The field Length of the selected strips in the Visualizer `view` (STRIPS). It is there while Edit room is on and a selected fixture has pixels. */
export const stripLengthOf = (view: Locator) => fieldIn(view, "Strip", "Length");

/** "R" for a red point, "G" for a green one, and "" for each other. */
const letterOf = ([red, green, blue]: number[]) => (isRed([red, green, blue]) ? "R" : isRed([green, red, blue]) ? "G" : "");

/** Where the red and the green light is in the 3D picture, in px of the window. */
export async function stripIn(canvas: Locator, what: string) {
  const isLit = (colour: number[]) => letterOf(colour) !== "";
  const points = await pointsIn(canvas, await drawnAs(canvas, what, (picture) => picture.some(isLit), EDGE_PX), isLit, EDGE_PX);
  const [xs, ys] = [points.map(([x]) => x), points.map(([, y]) => y)];
  const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  return { points, wide: right - left + EDGE_PX, high: bottom - top + EDGE_PX, x: (left + right) / 2, y: (top + bottom) / 2 };
}

/** The colours of the segments from left to right in the 3D picture, for example "RGRG", along the middle of a strip that lies level. */
export async function segmentsIn(canvas: Locator, what: string) {
  const { y } = await stripIn(canvas, what);
  const box = await boxOf(canvas);
  const row = await pixelsAt(canvas.page(), Array.from({ length: Math.floor(box.width) }, (_, x): [number, number] => [Math.floor(box.x) + x, Math.round(y)]));
  return row.map(letterOf).join("").replace(/(.)\1+/g, "$1");
}

/** A point as a letter: "R", "G", "B" or "W" for a segment at full, "K" for black, "X" for grey, and "" for each other. */
function fullOf([red, green, blue]: number[]) {
  const [least, most] = [Math.min(red, green, blue), Math.max(red, green, blue)];
  if (least > 200) return "W";
  const [at] = [red, green, blue].flatMap((part, index) => (part > 200 && [red, green, blue].every((other, each) => each === index || other < 60) ? [index] : []));
  if (at !== undefined) return "RGB"[at];
  return most < 25 ? "K" : least >= 40 && most - least <= 30 ? "X" : "";
}

/** A run of points with one letter in a line of the picture, in px of the window: from its first point to its last one. */
type Run = { letter: string; from: number; to: number };

/** The runs of the line `y` of the 3D picture from `left` to `right`. */
export async function runsIn(canvas: Locator, y: number, { left, right }: { left: number; right: number }): Promise<Run[]> {
  await drawnAs(canvas, "the light of now", () => true);
  const line = await pixelsAt(canvas.page(), Array.from({ length: right - left + 1 }, (_, at): [number, number] => [left + at, y]));
  return line.map(fullOf).reduce<Run[]>((runs, letter, at) => {
    const last = runs.at(-1);
    if (last?.letter === letter) last.to = left + at;
    else runs.push({ letter, from: left + at, to: left + at });
    return runs;
  }, []);
}

/**
 * The rows of the strips and panels with light in the 3D picture, from the top to the bottom. A row lies level.
 * `text` has its colours from left to right, for example "RGRG", from the line `y` that shows the most points at full. A row that is less than 2 px high can have no such line.
 */
export async function rowsIn(canvas: Locator, what: string) {
  const isLit = (colour: number[]) => letterOf(colour) !== "" || isRed([colour[2], colour[0], colour[1]]);
  const points = await pointsIn(canvas, await drawnAs(canvas, what, (picture) => picture.some(isLit), EDGE_PX), isLit, EDGE_PX);
  const xs = points.map(([x]) => x);
  const [left, right] = [Math.floor(Math.min(...xs)) - EDGE_PX, Math.floor(Math.max(...xs)) + EDGE_PX];
  const bands: number[][] = [];
  for (const y of [...new Set(points.map(([, y]) => Math.floor(y)))].sort((one, other) => one - other)) {
    if (y - (bands.at(-1)?.at(-1) ?? -Infinity) > EDGE_PX) bands.push([]);
    bands.at(-1)!.push(y);
  }
  const rows = [];
  for (const band of bands) {
    const [top, bottom] = [band[0], band.at(-1)!];
    const middle = Math.round((top + bottom) / 2);
    const lines = [-2, -1, 0, 1, 2].map((by) => middle + by);
    const colours = await pixelsAt(canvas.page(), lines.flatMap((y) => Array.from({ length: right - left + 1 }, (_, at): [number, number] => [left + at, y])));
    const letters = lines.map((_, at) => colours.slice(at * (right - left + 1), (at + 1) * (right - left + 1)).map(fullOf).map((letter) => ("RGB".includes(letter) ? letter : "")));
    const counts = letters.map((line) => line.filter((letter) => letter !== "").length);
    const best = counts.indexOf(Math.max(...counts));
    const lit = letters[best].flatMap((letter, at) => (letter === "" ? [] : [left + at]));
    rows.push({ y: lines[best], middle, high: bottom - top + EDGE_PX, left: lit[0], right: lit.at(-1)!, text: letters[best].join("").replace(/(.)\1+/g, "$1") });
  }
  return rows;
}

/** A window of 2560 by 1440 px: each of the 80 segments of a strip of 5 m has 2 px or more, also from the front of a room. */
export async function enlarge(page: Page) {
  await page.setViewportSize({ width: 2560, height: 1440 });
  await fitted(page);
}

/** The group Strip of Edit room in the Visualizer `view`. */
export const stripFieldsOf = (view: Locator) => view.getByRole("group", { name: "Strip", exact: true });

/** The operator presses the toggle `name` of the group Strip, and it is then on or off. */
export async function toggleStrip(view: Locator, name: "Starts right" | "Zigzag", on: boolean) {
  const button = stripFieldsOf(view).getByRole("button", { name, exact: true });
  await expect(button, `${name} before the press`).toHaveAttribute("aria-pressed", String(!on));
  await button.click();
  await expect(button, `${name} after the press`).toHaveAttribute("aria-pressed", String(on));
}

/** The note of the group Strip: the segments of the selected strip, and what does not fit. */
export const expectSegments = (view: Locator, segments: number, unused: number, unpatched: number) =>
  expect(stripFieldsOf(view).getByText(`${segments} segments. ${unused} heads with no segment. ${unpatched} segments with no head.`, { exact: true })).toBeVisible();

/** The operator has only `fixtures` selected. */
export async function selectOnly(engine: string, fixtures: number[]) {
  const selected = async () => (await query(engine)).programmer.fixtures;
  const now = await selected();
  for (const fixture of [...now.filter((each) => !fixtures.includes(each)), ...fixtures.filter((each) => !now.includes(each))]) expect(await request(engine, { Select: { press: { Fixture: { fixture } } } })).toBe("Accepted");
  expect(new Set(await selected())).toEqual(new Set(fixtures));
}

/** Sets `channels` of the fixture `fixture` to `value`. One command takes 40 of them. */
export async function setChannelsOf(engine: string, fixture: number, channels: number[], value: number) {
  for (let at = 0; at < channels.length; at += 40) {
    const runs = channels.slice(at, at + 40).map((channel): [number, number] => [channel, channel]);
    expect(await send(engine, { SetChannels: { target: { Fixture: { fixture } }, channels: runs, value } })).toBe("Accepted");
  }
}

/** The fixture `fixture` goes to `at` in mm and stands upright there. */
export async function putAt(engine: string, fixture: number, at: [x: number, y: number, z: number]) {
  const members = [{ Fixture: { fixture } }];
  for (const [index, axis] of (["X", "Y", "Z"] as const).entries()) {
    expect(await send(engine, { Place: { members, act: { To: { axis, mm: at[index] } } } })).toBe("Accepted");
    expect(await send(engine, { Place: { members, act: { AngleTo: { axis, angle: 0 } } } })).toBe("Accepted");
  }
}
