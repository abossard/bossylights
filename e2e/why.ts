// What the view Why says about the sources and the masters of the selected channel (WHY-SOURCES). The lines of the source in control are in `why-view.spec.ts` (A 28).
import type { Locator, Page } from "@playwright/test";
import { expect, type Clock } from "./engine";
import { useLayout } from "./layout";
import { showUniverse } from "./rigs";
import { afterEngine } from "./settled";

/** When a source started: between these 2 engine times, in ms. */
export type Started = { from: number; to: number };

/**
 * The words of each reason: `wins` for the first source, against the next one, and `loses` for each other source, against the first one.
 * The home value is last. When it is the only one, no other source has the channel.
 */
export const REASON = {
  programmer: { wins: "Highest priority", loses: "Below the programmer" },
  priority: { wins: "Higher priority", loses: "Lower priority" },
  highest: { wins: "Highest value", loses: "Lower value" },
  latest: { wins: "Latest", loses: "Started earlier" },
  only: { wins: "Only source" },
  /** Of 2 sources of one show of a song: their levels, and the places of 2 things of its take. */
  songLevel: { wins: "Higher level", loses: "Lower level" },
  take: { wins: "Higher in the take", loses: "Lower in the take" },
  /** Of the shows of 2 decks, where the highest value does not decide. */
  show: { wins: "Upper show", loses: "Lower show" },
  doctor: { wins: "Highest priority", loses: "Below Doctor" },
  home: { wins: "No other source", loses: "Lowest priority" },
} as const;

/** The reason of an FX that acts on the value of the channel, on each line. An FX that does not act on it has the reason of its cue. */
export const FX_ACTS = "Changes the value";

/**
 * One line of the list of sources: the source, its reason, and with a time also when it started and who started it: "hand", "Doctor", the title of the song, or a cue stack and a cue.
 * A part of the show of a song has its time in the time of the song: `on`, in ms.
 */
export type Source = { source: string; reason: string; started?: Started; on?: number; by?: string };

/** The last source while another source has control, and the only one while none has. */
export const HOME_BELOW: Source = { source: "Home value", reason: REASON.home.loses };
export const HOME_ALONE: Source = { source: "Home value", reason: REASON.home.wins };

/** One line of the list of masters: its name, its level in percent, and the value before and after it. Blackout has no level. In the Fade of a channel value that the programmer let go, a master has no values. */
export type Master = { name: string; percent?: number; values?: [before: number, after: number] };

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
/** The words `parts` in their order, with only spaces and points between them. Each part is the text of a pattern. */
const inOrder = (parts: string[]) => new RegExp(`^\\s*${parts.join("[\\s.,:·]*")}[\\s.]*$`);
const clockText = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

/** The engine times around `act`, which starts a source. */
export async function starting(clock: Clock, act: () => Promise<unknown>): Promise<Started> {
  const from = await clock.now();
  await act();
  return { from, to: await clock.now() };
}

/** Each text of the time that a source is on, which started at `started`, at the engine time `now`: whole seconds, rounded down or up. */
function timesOf({ from, to }: Started, now: number): string {
  // The picture of the page can be 1 frame older than the last frame.
  const frame = 50;
  const [least, most] = [Math.max(0, Math.floor((now - to - frame) / 1000)), Math.ceil((now - from + frame) / 1000)];
  return `(${Array.from({ length: most - least + 1 }, (_, at) => clockText(least + at)).join("|")})`;
}

/** The view Why in the layout Patch. */
async function whyOf(page: Page): Promise<Locator> {
  await useLayout(page, "Patch");
  return page.getByRole("region", { name: "Why", exact: true });
}

/** Presses the cell of `channel`, for example "1/27", on the universe grid of the Patch. */
export async function pressChannel(page: Page, channel: string) {
  await useLayout(page, "Patch");
  const patch = page.getByRole("region", { name: "Patch", exact: true });
  const universe = Number(channel.split("/")[0]);
  await showUniverse(patch, universe);
  const cell = patch.getByRole("grid", { name: `Universe ${universe}`, exact: true }).getByRole("gridcell", { name: channel, exact: true });
  await cell.click();
  await expect(cell).toHaveAttribute("aria-selected", "true");
}

/**
 * Why has the list "Sources of NAME", with the name of the channel in its fixture type, or "Sources" for a channel with no fixture. It has exactly `sources`, in this order, for example
 * "Cue stack 2, Cue 1. Highest value. On for 0:12. By hand." The home value has no time, and nobody starts it.
 */
export async function expectSources(page: Page, clock: Clock, name: string | undefined, sources: Source[]) {
  const why = await whyOf(page);
  const now = await clock.now();
  const lines = why.getByRole("list", { name: name === undefined ? "Sources" : `Sources of ${name}`, exact: true }).getByRole("listitem");
  await expect(lines).toHaveText(
    sources.map(({ source, reason, on, started = on === undefined ? undefined : { from: now - on, to: now - on }, by }) =>
      inOrder([escaped(source), escaped(reason), ...(started ? [`On for\\s*${timesOf(started, now)}`] : []), ...(by === undefined ? [] : [`By\\s*${escaped(by)}`])]),
    ),
  );
}

/**
 * Why has the list "Masters" with exactly `masters`, in this order, for example "Grand Master 50%: 255 to 128". With no master it has no list.
 * `atOutput` reads the byte of the channel at the DMX output: it is the value after the last master.
 */
export async function expectMasters(page: Page, masters: Master[], atOutput: () => Promise<number>) {
  const list = (await whyOf(page)).getByRole("list", { name: "Masters", exact: true });
  await expect(list).toHaveCount(masters.length > 0 ? 1 : 0);
  await expect(list.getByRole("listitem")).toHaveText(
    masters.map(({ name, percent, values }) => inOrder([escaped(name), ...(percent === undefined ? [] : [`${percent}%`]), ...(values ? [`${values[0]} to ${values[1]}`] : [])])),
  );
  const last = masters.at(-1)?.values?.[1];
  if (last !== undefined) await afterEngine(atOutput).toBe(last);
}

/** What the graph of Why says in words: the lowest and the highest byte of the last 60 s, and the byte now. */
export type Past = { lowest: number; highest: number; now: number };

/**
 * Why has the graph of the selected channel for the last 60 s, with the words of `past`. The graph has a fixed scale from 0 to 255 over its full height, so its
 * lowest and highest point are at the bytes of `past`. Its newest end is at the right, and it is as long as the time of the engine, 60 s at most.
 * With `steady`, the last 10 s have only values from the lowest to the highest byte of `steady`, and these 2.
 */
export async function expectPast(page: Page, clock: Clock, { lowest, highest, now }: Past, steady?: { lowest: number; highest: number }) {
  const graph = (await whyOf(page)).getByRole("img", { name: `The last 60 s, lowest ${lowest}, highest ${highest}, now ${now}`, exact: true });
  await expect(graph).toHaveCount(1);
  await graph.scrollIntoViewIfNeeded();
  /** The points of each line of the graph: `x` from 0 at the left to 1 at the right, `value` from 0 at the bottom to 255 at the top. */
  const points = await graph.evaluate((svg) => {
    const box = svg.getBoundingClientRect();
    return [...svg.querySelectorAll<SVGGeometryElement>("path, polyline, polygon")].flatMap((line) => {
      const [length, onScreen] = [line.getTotalLength(), line.getScreenCTM()!];
      const count = 5000;
      return Array.from({ length: count + 1 }, (_, at) => line.getPointAtLength((length * at) / count).matrixTransform(onScreen)).map(({ x, y }) => ({
        x: (x - box.left) / box.width,
        value: 255 * (1 - (y - box.top) / box.height),
      }));
    });
  });
  // 2 pixels of a graph with the height of a button, and 1 s for its ends.
  const near = (value: number, wanted: number) => expect(Math.abs(value - wanted), `${value} is ${wanted} in the graph`).toBeLessThanOrEqual(12);
  const checkValues = (some: typeof points, { lowest, highest }: { lowest: number; highest: number }) => {
    near(Math.min(...some.map(({ value }) => value)), lowest);
    near(Math.max(...some.map(({ value }) => value)), highest);
  };
  checkValues(points, { lowest, highest });
  const second = 1 / 60;
  const [left, right] = [Math.min(...points.map(({ x }) => x)), Math.max(...points.map(({ x }) => x))];
  expect(Math.abs(right - 1), "the newest end is at the right").toBeLessThanOrEqual(second);
  expect(Math.abs(left - Math.max(0, 1 - (await clock.now()) / 60_000)), "the graph starts with the engine").toBeLessThanOrEqual(second);
  if (steady) checkValues(points.filter(({ x }) => x > 1 - 10 * second), steady);
}
