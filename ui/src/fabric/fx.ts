// An FX as the engine takes it: layers that each draw a picture, and what the picture of all of them drives. Only data and calculations.
import type { CueColour, Reply } from "../engine-api";
import { nameOfScript } from "./fx-words";
import type { Of } from "./things";

/** A script or a shape as the script folders have it. */
export type ScriptFile = Extract<Reply, { FxScripts: unknown }>["FxScripts"]["scripts"][number];
export type MoveShape = "Circle" | "Eight" | "Line" | "Line2" | "Diamond" | "Square" | "SquareChoppy" | "SquareTrue" | "Leaf";
/** `width` and `height` are the full path in degrees, and `spread` is in percent of 1 cycle. */
export interface Move { shape: MoveShape; width: number; height: number; turn: number; spread: number }
/** What a layer draws: 1 colour, the script or the shape of this file, or a movement of the heads. */
export type Draws = "Colour" | { Script: string } | { Move: Move };
export interface OnBeat { effect: "Mirror" | "Invert" | "Blackout" | "Whiteout"; selection: "Downbeat" | "Walk" | "Random"; along: "Rows" | "Columns" }
/** `round`, `hold` and the fades are in beats, or in seconds when the layer follows them. */
export interface Layer {
  key: number; on: boolean; draws: Draws; settings: Record<string, string>;
  colours: CueColour[]; invert: boolean; background: CueColour | null;
  level: number; join: "Normal" | "Mask" | "Add" | "Subtract"; gives: "Colour" | "Brightness";
  speed: number; follows: "Tempo" | "Seconds" | "Steps"; order: "Loop" | "PingPong" | "Once" | "Random"; back: boolean;
  round: number; fade_in: number; hold: number; fade_out: number;
  turn: "None" | "Quarter" | "Half" | "ThreeQuarters"; mirror: { horizontal: boolean; vertical: boolean; blend: "Flip" | "Max" | "Average" | "Add" };
  x: number; y: number; on_beat: OnBeat | null;
}
/** A light in the picture: a fixture, or its part `part`. */
export interface Light { kind: "Fixture"; id: number; part?: number }
export interface Grid { columns: number; rows: number; cells: [Light, number][] }
/** The cell of each light, as the engine gives it: its own one, else the next free one. */
export function cellsOf(lights: readonly Light[], grid: Grid | undefined): number[] {
  const own = new Map(grid?.cells.map(([light, cell]) => [keyOfLight(light), cell]));
  const used = new Set(own.values());
  let next = 0;
  return lights.map((light) => {
    const cell = own.get(keyOfLight(light));
    if (cell !== undefined) return cell;
    while (used.has(next)) next++;
    used.add(next);
    return next;
  });
}
const keyOfLight = ({ id, part }: Light) => `${id}/${part ?? ""}`;
/** `layers`: the lowest one first. */
export interface Fx { layers: Layer[]; drives: Of[]; white: "Rgb" | "Rgbw" | "RgbwBrighter"; grid?: Grid }

const colour = (red: number, green: number, blue: number): CueColour => ({ red, green, blue });
/** The colours of a layer as it starts. */
export const COLOURS = [colour(100, 0, 0), colour(0, 100, 0), colour(0, 0, 100), colour(100, 100, 100), colour(0, 0, 0)] as const;
/** What a layer has when it starts. */
export const LAYER: Omit<Layer, "key" | "draws"> = {
  on: true, settings: {}, colours: [...COLOURS], invert: false, background: null, level: 100, join: "Normal", gives: "Colour", speed: 1, follows: "Tempo", order: "Loop", back: false,
  round: 8, fade_in: 0, hold: 0, fade_out: 0, turn: "None", mirror: { horizontal: false, vertical: false, blend: "Flip" }, x: 0, y: 0, on_beat: null,
};
const MOVE: Omit<Move, "shape"> = { width: 90, height: 60, turn: 0, spread: 100 };

/** What he selects in the library. */
export type Pattern = Draws;
/** The movements, by their names on the screen. */
export const MOVEMENTS: Record<string, MoveShape> = { Circle: "Circle", Eight: "Eight", Line: "Line", "Diagonal line": "Line2", Diamond: "Diamond", Square: "Square", "Square, stepped": "SquareChoppy", "Square, corners only": "SquareTrue", Leaf: "Leaf" };
export const movement = (shape: MoveShape): Pattern => ({ Move: { shape, ...MOVE } });
export const moveOf = ({ draws }: Pick<Layer, "draws">) => (typeof draws === "object" && "Move" in draws ? draws.Move : undefined);
export const fileOf = ({ draws }: Pick<Layer, "draws">) => (typeof draws === "object" && "Script" in draws ? draws.Script : undefined);
/** The 8 shapes are files of the desk with this name. */
export const isShape = (file: string) => /^shape[a-z]+\.js$/.test(file);

export function nameOfPattern(pattern: Pattern, scripts: readonly ScriptFile[]) {
  if (pattern === "Colour") return "Solid colour";
  if ("Move" in pattern) return Object.keys(MOVEMENTS).find((name) => MOVEMENTS[name] === pattern.Move.shape)!;
  return nameOfScript(scripts.find(({ file }) => file === pattern.Script) ?? { file: pattern.Script, name: pattern.Script });
}
/** The text that names what a layer draws, whatever its settings are. */
export const keyOfPattern = (pattern: Pattern) => (pattern === "Colour" ? pattern : "Move" in pattern ? pattern.Move.shape : pattern.Script);

/** A layer with this pattern. A script that gives its own light changes with the beat, so it is over the layers below it with Add. */
export const newLayer = (draws: Pattern, over: readonly Layer[]): Layer => ({ ...structuredClone(LAYER), key: Math.max(0, ...over.map(({ key }) => key)) + 1, draws, ...(over.length > 0 && { join: "Add" as const }) });
export const newFx = (draws: Pattern): Fx => ({ layers: [newLayer(draws, [])], drives: ["Colour"], white: "Rgbw" });
export const changeLayer = (fx: Fx, key: number, part: Partial<Layer>): Fx => ({ ...fx, layers: fx.layers.map((layer) => (layer.key === key ? { ...layer, ...part } : layer)) });
/** The layer `key` goes to the place `to`, from 0 for the lowest one. */
export function moveLayer(fx: Fx, key: number, to: number): Fx {
  const layer = fx.layers.find((each) => each.key === key);
  const others = fx.layers.filter((each) => each !== layer);
  return layer ? { ...fx, layers: [...others.slice(0, to), layer, ...others.slice(to)] } : fx;
}

/** What an FX can drive, by its name on the screen. The numbers are those of the controls of the configuration. */
export const DRIVES: Record<string, Of> = {
  Colour: "Colour", White: { Control: 7 }, "Cold white": { Control: 8 }, "Warm white": { Control: 9 }, Amber: { Control: 10 }, UV: { Control: 14 }, Lime: { Control: 11 },
  Dimmer: "Intensity", Strobe: { Control: 25 }, Zoom: { Control: 18 }, Focus: { Control: 19 }, Iris: { Control: 20 },
};
const isSame = (one: Of, other: Of) => JSON.stringify(one) === JSON.stringify(other);
export const drives = (fx: Fx, name: string) => fx.drives.some((of) => isSame(of, DRIVES[name]!));
export const toggleDrive = (fx: Fx, name: string): Fx => ({ ...fx, drives: Object.values(DRIVES).filter((of) => (isSame(of, DRIVES[name]!) ? !drives(fx, name) : fx.drives.some((own) => isSame(own, of)))) });
/** Those that the selected fixtures have. */
export const drivesOf = (controls: readonly { of: Of }[]) => Object.keys(DRIVES).filter((name) => controls.some(({ of }) => isSame(of, DRIVES[name]!)));

/** The rows and columns with other sizes: the lights keep their order and fill the rows. */
export function regrid({ cells }: Grid, to: { columns: number } | { rows: number }): Grid {
  const columns = "columns" in to ? to.columns : Math.max(1, Math.ceil(cells.length / to.rows));
  const rows = Math.max("rows" in to ? to.rows : 1, Math.ceil(cells.length / columns));
  return { columns, rows, cells: [...cells].sort((a, b) => a[1] - b[1]).map(([light], at) => [light, at]) };
}
/** The light in the cell `from` goes to the cell `to`. The light that was there takes its place. */
export const swapCells = (grid: Grid, from: number, to: number): Grid => ({ ...grid, cells: grid.cells.map(([light, cell]) => [light, cell === from ? to : cell === to ? from : cell]) });

/** The scripts with each word of the text in their name, or in the name of their file. */
export const isFound = (text: string, name: string, file = "") => text.toLowerCase().split(/\s+/).every((word) => `${name} ${file}`.toLowerCase().includes(word));
