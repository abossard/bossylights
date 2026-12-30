// A pixel panel: its size, the way of its wire, and the channels of its pixels. The engine gives the channels to the lights, and this is their picture before and after Add. Calculations only.
import type { Panel } from "../engine-api";
import { UNIVERSE, universeOf } from "./channels";
import type { PanelChange } from "./things";

/** The most pixels of a side, and of a panel. */
const MOST = { side: 1024, pixels: 8192 };

/** The choices of a panel as the operator reads them: the words for each value of the engine. */
export const WAYS = {
  color: { name: "Colour order", words: { Rgb: "RGB", Grb: "GRB", Bgr: "BGR", Rgbw: "RGBW", Grbw: "GRBW" } },
  split: { name: "Split across universes", words: { FullRows: "Full rows", FullPixels: "Full pixels", Fill: "Fill each universe" } },
  corner: { name: "Start corner", words: { TopLeft: "Top left", TopRight: "Top right", BottomLeft: "Bottom left", BottomRight: "Bottom right" } },
  wire: { name: "Wire", words: { Snake: "Snake", Zigzag: "Same direction" } },
  along: { name: "Direction", words: { Rows: "Rows", Columns: "Columns" } },
} as const;
export type Way = keyof typeof WAYS;
export const wordsOf = (way: Way): string[] => Object.values(WAYS[way].words);

export const NEW_PANEL: Panel = { columns: 32, rows: 10, color: "Rgbw", wiring: { corner: "TopLeft", wire: "Snake", along: "Rows", split: "FullPixels" } };

export const wayOf = ({ color, wiring }: Panel, way: Way): string => (WAYS[way].words as Record<string, string>)[{ color, ...wiring }[way]] ?? "";
/** The change for a word of a choice. A word that the choice does not have changes nothing. */
export function changeTo(way: Way, word: string): PanelChange {
  const value = Object.entries(WAYS[way].words).find(([, each]) => each === word)?.[0];
  return (value === undefined ? {} : way === "color" ? { color: value } : { wiring: { [way]: value } }) as PanelChange;
}
export const changed = (panel: Panel, to: PanelChange): Panel => ({ ...panel, ...to, wiring: { ...panel.wiring, ...to.wiring } });

/** Why a size does not fit, for the field that has the fault. */
export function sizeFault(columns: string, rows: string): { columns?: string; rows?: string } {
  const isSide = (text: string) => /^[1-9]\d*$/.test(text) && Number(text) <= MOST.side;
  const side = `Type a number from 1 to ${MOST.side}`;
  if (!isSide(columns) || !isSide(rows)) return { ...(!isSide(columns) && { columns: side }), ...(!isSide(rows) && { rows: side }) };
  if (Number(columns) * Number(rows) <= MOST.pixels) return {};
  return { [Number(columns) >= Number(rows) ? "columns" : "rows"]: `At most ${MOST.pixels} pixels` };
}
/** The panel in the text of a table, as in "32 x 10 RGBW / Bottom left / Same direction / Rows / Full pixels". */
export function panelIn(text: string): Panel | undefined {
  const [size = "", ...ways] = text.split("/").map((part) => part.trim());
  const [, columns = "", rows = "", color = ""] = /^(\d+) ?x ?(\d+) (\w+)$/i.exec(size) ?? [];
  if (Object.keys(sizeFault(columns, rows)).length > 0 || !wordsOf("color").includes(color)) return undefined;
  const changes = [{ columns: Number(columns), rows: Number(rows) }, changeTo("color", color), ...ways.flatMap((word) => (Object.keys(WAYS) as Way[]).map((way) => changeTo(way, word)))];
  return changes.reduce<Panel>(changed, NEW_PANEL);
}
/** The text of a panel for a table. `panelIn` reads it again. */
export const panelText = (panel: Panel) => [`${panel.columns} x ${panel.rows} ${wayOf(panel, "color")}`, ...(["corner", "wire", "along", "split"] as const).map((way) => wayOf(panel, way))].join(" / ");

const channelsOf = ({ color }: Panel) => color.length;
export const sizeOf = (panel: Panel) => panel.columns * panel.rows * channelsOf(panel);

/** The place of each pixel in the order of the wire. */
function wireOf({ columns, rows, wiring: { corner, wire, along } }: Panel): [column: number, row: number][] {
  const [lines, long] = along === "Rows" ? [rows, columns] : [columns, rows];
  return Array.from({ length: lines * long }, (_, pixel) => {
    const line = Math.floor(pixel / long);
    const at = wire === "Snake" && line % 2 === 1 ? long - 1 - (pixel % long) : pixel % long;
    const [column, row] = along === "Rows" ? [at, line] : [line, at];
    return [corner.endsWith("Right") ? columns - 1 - column : column, corner.startsWith("Bottom") ? rows - 1 - row : row];
  });
}
/** The first channel of each pixel in the order of the wire, with the first one at `at`. */
function startsOf(panel: Panel, at: number): number[] {
  const { columns, rows, wiring: { along, split } } = panel;
  const size = channelsOf(panel);
  const line = along === "Rows" ? columns : rows;
  // These pixels stay together in a universe. A line that is longer than a universe can only keep each pixel together.
  const together = split === "FullRows" && line * size <= UNIVERSE ? line : 1;
  let next = at;
  return Array.from({ length: columns * rows }, (_, pixel) => {
    if (split !== "Fill" && pixel % together === 0 && (next % UNIVERSE) + together * size > UNIVERSE) next = Math.ceil(next / UNIVERSE) * UNIVERSE;
    next += size;
    return next - size;
  });
}

/** What a panel uses of a universe. `cut`: its last pixel continues in the next universe. `path` has a box for each pixel that starts there. */
export interface Part {
  universe: number;
  pixels: number;
  first: number;
  last: number;
  cut: boolean;
  path: string;
}
/** The picture of a panel, in units of 1 pixel: its universes, the line of the wire, and where the wire starts. */
export interface PanelPicture {
  parts: Part[];
  wire: string;
  from: string;
}
export function pictureOf(panel: Panel, at: number): PanelPicture {
  const [wire, starts, size] = [wireOf(panel), startsOf(panel, at), channelsOf(panel)];
  const parts = new Map<number, Part>();
  /** The part of the universe with this channel, which is now the last one in it. */
  const use = (channel: number) => {
    const universe = universeOf(channel);
    const address = (channel % UNIVERSE) + 1;
    const part = parts.get(universe) ?? { universe, pixels: 0, first: address, last: address, cut: false, path: "" };
    parts.set(universe, Object.assign(part, { last: address }));
    return part;
  };
  starts.forEach((start, pixel) => {
    const [column, row] = wire[pixel]!;
    const part = use(start);
    part.pixels++;
    part.path += `M${column + 0.08} ${row + 0.05}h.84v.7h-.84z`;
    for (let channel = start + 1; channel < start + size; channel++) part.cut ||= use(channel) !== part;
  });
  const points = wire.map(([column, row]) => `${column + 0.5} ${row + 0.86}`);
  return { parts: [...parts.values()], wire: `M${points.join("L")}`, from: `M${points[0]}h0` };
}
