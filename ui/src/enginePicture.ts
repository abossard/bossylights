// The picture of the view Engine (ENGINE-GRAPH): where each part stands, and what a fault marks.
// Calculations only.
import type { Reply } from "./engine-api";

type Told = Extract<Reply, { Engine: unknown }>["Engine"];
type Incident = Told["incidents"][number];
type Part = Incident["findings"][number]["part"];
export type PartNow = Told["parts"][number];
export type Line = NonNullable<Told["lines"]>[number];
export type Level = Incident["reaches"];
export type Box = { x: number; y: number; w: number };

export const idOf = ({ kind, number }: Part): string => `${kind} ${number}`;

const COLUMNS = ["Comes in", "Reads", "Plays", "Frame", "Goes out", "Lights"];
const COLUMN: Record<Part["kind"], number> = { engine: 0, window: 0, controller: 0, virtualdj: 0, audio: 0, press: 1, tempo: 1, playhead: 1, programmer: 2, cuestack: 2, song: 2, fx: 2, frame: 3, output: 4, group: 5, light: 5 };
/** The kinds of parts in their order, from the inputs to the lights. */
export const KINDS = Object.keys(COLUMN);

/** The height of the column names, the room of one part, and the height of its button. */
const TOP = 22;
const ROW = 50;
export const NODE = 46;
/** The room under the last row. */
const END = 8;

/** The size of the place that the picture has, in px. */
export type Room = { width: number; height: number };
type Column = {
  name: string;
  x: number;
  w: number;
  /** Where its first row begins. */
  top: number;
  /** How many parts it had when it came, and the row of each part, from 0. */
  first: number;
  rows: Map<string, number>;
};
/** `height` is what all rows need, and `within` is the height of the place. */
export type Layout = { places: Map<string, Box>; columns: Column[]; height: number; within: number };

/** How many rows a column needs for the parts at `rows`. */
const rowsOf = (rows: Map<string, number>): number => Math.max(...rows.values()) + 1;

/**
 * Where each part stands in a place of `width` and `height`, and the columns that have a part. A view with fewer columns gives its room to the others.
 * The parts of a new column are in the middle of the place, so they show with no scroll. After that, a part keeps its row from the layout `before` while it shows, and a new part gets the first free row.
 * A column moves only when the height of the place changes: it begins where its first parts are in the middle, or higher when its last part needs that. How high the place was before says nothing about it.
 */
export function layoutOf(parts: readonly Part[], { width, height }: Room, before?: Layout): Layout {
  const used = [...new Set(parts.map(({ kind }) => COLUMN[kind]))].sort((a, b) => a - b);
  const room = (width - 24) / Math.max(used.length, 1);
  const w = Math.max(0, Math.min(used.length < 4 ? 240 : 178, room - (width < 900 ? 14 : 26)));
  const places = new Map<string, Box>();
  const columns = used.map((each, at): Column => {
    const list = parts.filter(({ kind }) => COLUMN[kind] === each).map(idOf);
    const name = COLUMNS[each];
    const was = before?.columns.find((column) => column.name === name);
    const rows = new Map(list.flatMap((id) => (was?.rows.has(id) ? [[id, was.rows.get(id)!]] : [])));
    const taken = new Set(rows.values());
    let free = 0;
    for (const id of list) {
      if (rows.has(id)) continue;
      while (taken.has(free)) free += 1;
      taken.add(free);
      rows.set(id, free);
    }
    const first = was?.first ?? list.length;
    const spare = height - TOP - END;
    const top = was && before?.within === height ? was.top : TOP + Math.max(0, Math.min((spare - first * ROW) / 2, spare - rowsOf(rows) * ROW));
    for (const [id, row] of rows) places.set(id, { x: 12 + at * room + (room - w) / 2, y: top + (row + 0.5) * ROW, w });
    return { name, x: 12 + at * room, w: room, top, first, rows };
  });
  return { places, columns, height: Math.max(0, ...columns.map(({ top, rows }) => top + rowsOf(rows) * ROW + END)), within: height };
}

/** The line from the right side of `from` to the left side of `to`. */
export function curve(from: Box, to: Box): string {
  const x = from.x + from.w;
  const bend = Math.max(26, (to.x - x) * 0.45);
  return `M${x} ${from.y}C${x + bend} ${from.y} ${to.x - bend} ${to.y} ${to.x} ${to.y}`;
}

type Fault = { role: "cause" | "hit" | "exposed"; level: Level };
/** What a part is on the way of a press: the press passed it, or waits for it. */
type OnWay = "way" | "waits";
/** What the picture marks: the parts and the lines of a fault, or of the way of a press. */
export type Marks = { parts: Map<string, { role: Fault["role"] | OnWay; level?: Level }>; lines: Map<string, { level?: Level; through?: boolean; way?: boolean }> };

export const lineId = (from: Part, to: Part): string => `${idOf(from)}>${idOf(to)}`;

const RANK: Record<Level, number> = { desk: 0, show: 1, light: 2 };
/** A finding that ended at most so long before the data still marks its part, in ms. */
const STILL_MS = 300;

/** What the picture marks at the time `asOf`: the parts of each incident, and the lines between them, also through quiet parts. */
export function marksOf(incidents: readonly Incident[], lines: readonly Line[], asOf: number): Marks {
  const parts = new Map<string, Fault>();
  const marked = new Map<string, { level: Level; through: boolean }>();
  for (const incident of incidents) {
    const level = incident.reaches;
    const now = incident.findings.filter(({ end }) => end + STILL_MS >= asOf);
    if (now.length === 0) continue;
    const causes = new Set(incident.cause.map(idOf));
    const hit = new Set([...causes, ...now.map(({ part }) => idOf(part))]);
    const put = (id: string, mark: Fault) => {
      const old = parts.get(id);
      if (!old || RANK[mark.level] > RANK[old.level] || (mark.role === "cause" && old.role !== "cause")) parts.set(id, mark);
    };
    for (const id of hit) put(id, { role: causes.has(id) ? "cause" : "hit", level });
    // The shortest way back from each part with a finding to another one.
    for (const { part } of now) {
      const start = idOf(part);
      if (causes.has(start)) continue;
      const ways = new Map<string, [string, string] | undefined>([[start, undefined]]);
      const queue = [start];
      for (let at = queue.shift(); at !== undefined; at = queue.shift()) {
        if (at !== start && hit.has(at)) {
          for (let way = ways.get(at); way; way = ways.get(way[1])) {
            const id = `${way[0]}>${way[1]}`;
            const old = marked.get(id);
            if (!old || RANK[level] > RANK[old.level]) marked.set(id, { level, through: !hit.has(way[0]) || !hit.has(way[1]) });
          }
          break;
        }
        for (const { from, to } of lines) {
          if (idOf(to) !== at || ways.has(idOf(from))) continue;
          ways.set(idOf(from), [idOf(from), at]);
          queue.push(idOf(from));
        }
      }
    }
    // What can get the fault, and did not change. A fault before the engine frame changes the values, but it stops no frame.
    if (incident.cause.length > 1 || incident.held.length > 0) continue;
    const reach = [...causes];
    for (let at = reach.shift(); at !== undefined; at = reach.shift()) {
      for (const { from, to } of lines) {
        const id = idOf(to);
        if (idOf(from) !== at || hit.has(id) || parts.has(id) || (to.kind === "frame" && from.kind !== "engine")) continue;
        put(id, { role: "exposed", level });
        reach.push(id);
      }
    }
  }
  return { parts, lines: marked };
}

/** What the picture marks of the way of a press: the parts of each step with a role, and the lines from each step to the next one. */
export function marksOfWay(steps: readonly { parts: Part[]; role?: OnWay }[], lines: readonly Line[]): Marks {
  const roles = steps.flatMap(({ parts, role }, at) => (role ? parts.map((part) => [idOf(part), { role, at }] as const) : []));
  const parts = new Map(roles);
  const way = lines.filter(({ from, to }) => parts.get(idOf(from))?.at === (parts.get(idOf(to))?.at ?? 0) - 1);
  return { parts, lines: new Map(way.map(({ from, to }) => [lineId(from, to), { way: true }])) };
}

/** The lines of the view Control: from each part that plays to each light that it controls. */
export const controlLines = (parts: readonly PartNow[]): Line[] => parts.flatMap((from) => from.controls.map((to) => ({ from, to })));

/** The colour of what a part plays: pink for the programmer, and the colour of the show for a cue stack. */
export const layerOf = ({ kind }: Part): "manual" | "show" => (kind === "programmer" ? "manual" : "show");
