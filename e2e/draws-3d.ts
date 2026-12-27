// The 3D picture of the Visualizer as the operator sees it, and when the window draws it (VISUALIZER-LIVE).
import { expect, type Locator, type Page } from "@playwright/test";
import { boxOf, pixelsAt } from "./layout";
import { settled } from "./settled";

type Own = { draws3d: { calls: number; frames: Set<number> } };

/** Counts, in each document that `page` opens from now, the calls that draw in 3D. Call it before the page opens. */
export const countDraws = (page: Page) =>
  page.addInitScript(() => {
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
