// The parts of the desk in the Engine map: their names, what each one does, their places and the ways between them. Only data and calculations.
import type { EngineAnswer, Part } from "../incidents";

export const MAP_PARTS = ["widgets", "fabric", "controls", "desk", "show", "values", "preview", "light", "output", "devices"] as const;
export type MapPart = (typeof MAP_PARTS)[number];

/** `why`: the reason for the way that the part is built. */
export const ABOUT: Record<MapPart, { name: string; does: string; why: string }> = {
  widgets: { name: "Widgets", does: "Each widget shows one kind of thing, for example the DMX map or the Rig.", why: "Each widget works without the others. You can move, add or remove a widget, and the other widgets still work." },
  fabric: { name: "Window", does: "It shows the widgets on the grid, stores your selection and reads the keys.", why: "The engine decides everything about the show, and the window shows the result. When you close the window, the engine still sends DMX." },
  controls: { name: "Inputs", does: "The MIDI controller sends the same commands as the window. The desk gets the beat from VirtualDJ and from the Audio input.", why: "A pad and a button in the window send the same command, so they always do the same thing." },
  desk: { name: "Command input", does: "It reads all commands. When the engine refuses a command, it says why.", why: "All commands come in at one place, in the order in which you give them. The engine can then undo each change of the show." },
  show: { name: "Show", does: "It has the fixtures, groups, cue stacks, pages, songs and outputs, and it saves each change in the show file.", why: "Only the engine changes the show. So the window, the controllers and the show file always have the same show." },
  values: { name: "Values", does: "The engine stores the values that you set until you record or release them.", why: "The engine stores the values, and not the window. They stay when you open another screen." },
  preview: { name: "Preview", does: "It calculates the values for the previews. It runs beside the output loop and does not stop it.", why: "A slow FX script in a preview does not change the DMX output." },
  light: { name: "DMX calculation", does: "It calculates the DMX values from the cue stacks, the FX, the song and the tempo.", why: "The outputs and the previews use the same calculation. So a preview shows what the fixtures will do." },
  output: { name: "Output loop", does: "It calculates each engine frame and sends it to the outputs. A window that fails does not stop it.", why: "It does not wait for the window, for a preview or for the show file. The DMX output continues when one of them is slow." },
  devices: { name: "Devices", does: "Each output sends DMX to its device, and the device sends it to the fixtures.", why: "Each output works without the others. A device that does not answer does not stop the other outputs." },
};

/** Where the engine measures each kind of its parts. */
export const PLACE_OF: Record<Part["kind"], MapPart> = {
  window: "fabric", controller: "controls", virtualdj: "controls", audio: "controls", press: "desk", programmer: "values",
  tempo: "light", playhead: "light", song: "light", cuestack: "light", fx: "light",
  engine: "output", frame: "output", output: "devices", group: "devices", light: "devices",
};

/** Left, top, width and height in percent of the picture. */
export type Place = readonly [left: number, top: number, width: number, height: number];
export const PLACES: Record<MapPart | "stage", Place> = {
  widgets: [0.8, 6, 15.2, 24], fabric: [0.8, 39.5, 15.2, 21.5], controls: [0.8, 72, 15.2, 21.5], desk: [24.5, 6, 10, 87.5],
  show: [43, 6, 14, 24], values: [66, 6, 14, 24], preview: [43, 40.5, 14, 22], light: [66, 40.5, 14, 22],
  output: [43, 72, 37, 21.5], devices: [87.5, 48, 11.7, 45.5], stage: [87.5, 6, 11.7, 30],
};
export const ZONES: readonly (readonly [name: string, place: Place])[] = [["The window", [0, 3, 16.8, 63]], ["The engine", [21.7, 3, 62.3, 95]], ["Outside", [0, 70, 16.8, 28]], ["Outside", [86.7, 3, 13.3, 95]]];

type Point = readonly [x: number, y: number];
interface Way { points: readonly Point[]; word?: string; at?: Point }
/** `stage` is the way of the light from the devices to the stage. */
export const WAYS = {
  "widgets>fabric": { points: [[8.4, 30], [8.4, 39.5]], word: "clicks and keys", at: [8.4, 34.7] },
  "fabric>desk": { points: [[16, 46], [24.5, 46]], word: "commands", at: [20.2, 46] },
  "desk>fabric": { points: [[24.5, 57], [16, 57]], word: "new state", at: [20.2, 57] },
  "controls>desk": { points: [[16, 83], [24.5, 83]], word: "commands", at: [20.2, 83] },
  "desk>show": { points: [[34.5, 18], [43, 18]], word: "show changes", at: [38.7, 18] },
  "show>values": { points: [[57, 18], [66, 18]], word: "fixtures", at: [61.5, 18] },
  "values>output": { points: [[80, 18], [82, 18], [82, 78], [80, 78]], word: "values", at: [82, 35.5] },
  "values>preview": { points: [[73, 30], [73, 35.5], [50, 35.5], [50, 40.5]], word: "values", at: [61.5, 35.5] },
  "desk>output": { points: [[34.5, 83], [43, 83]], word: "Go, Stop, faders", at: [38.7, 83] },
  "output>light": { points: [[73, 72], [73, 62.5]], word: "asks for the values", at: [73, 67.4] },
  "preview>light": { points: [[57, 51.5], [66, 51.5]], word: "asks for the values", at: [61.5, 51.5] },
  "preview>desk": { points: [[43, 51.5], [34.5, 51.5]], word: "pictures", at: [38.7, 51.5] },
  "output>devices": { points: [[80, 87], [87.5, 87]], word: "DMX", at: [83.8, 87] },
  stage: { points: [[93.4, 48], [93.4, 37]] },
} as const satisfies Record<string, Way>;
export type WayId = keyof typeof WAYS;
export const WAY_LIST = Object.entries(WAYS) as [WayId, Way][];
export const isFlat = ({ points: [from, to, more] }: Way) => more === undefined && from?.[1] === to?.[1];

/** The ways of a press from its input to the light, one after the other. */
export const waysOfPress = (from: Part | null): WayId[] => [...(from?.kind === "window" ? (["widgets>fabric", "fabric>desk"] as const) : from ? (["controls>desk"] as const) : []), "desk>output", "output>light", "output>devices", "stage"];

const text = ([x, y]: Point) => `${x} ${y}`;
const CORNER = 9;
const HEAD = 11;
/** The path of a way in a picture of `width` and `height` px, and the point of its arrow. */
export function drawnWay({ points }: Way, width: number, height: number): { line: string; head: string } {
  const all = points.map(([x, y]): Point => [(x * width) / 100, (y * height) / 100]);
  const toward = ([x, y]: Point, [toX, toY]: Point, far: number): Point => { const length = Math.hypot(toX - x, toY - y) || 1; return [x + ((toX - x) * far) / length, y + ((toY - y) * far) / length]; };
  const [end, last] = [all.at(-1)!, all.at(-2)!];
  const corners = all.slice(1, -1).map((point, at) => `L${text(toward(point, all[at]!, CORNER))}Q${text(point)} ${text(toward(point, all[at + 2]!, CORNER))}`);
  const back = toward(end, last, HEAD);
  const [x, y] = [(end[0] - back[0]) / 2, (end[1] - back[1]) / 2];
  return { line: `M${text(all[0]!)}${corners.join("")}L${text(toward(end, last, CORNER))}`, head: `M${text(end)}L${text([back[0] - y, back[1] + x])}L${text([back[0] + y, back[1] - x])}Z` };
}

const middleOf = ([left, top, width, height]: Place): Point => [left + width / 2, top + height / 2];
const ARROWS: Record<string, readonly [axis: 0 | 1, way: 1 | -1]> = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [1, -1], ArrowDown: [1, 1] };
/** The part that an arrow key goes to from the part `at`. */
export function nextPart(at: MapPart, key: string): MapPart | undefined {
  const arrow = ARROWS[key];
  if (!arrow) return undefined;
  const [axis, way] = arrow;
  const from = middleOf(PLACES[at]);
  const found = MAP_PARTS.flatMap((part) => {
    const to = middleOf(PLACES[part]);
    const far = (to[axis] - from[axis]) * way;
    return far > 4 ? [{ part, cost: far + 1.6 * Math.abs(to[1 - axis]! - from[1 - axis]!) }] : [];
  });
  return found.sort((a, b) => a.cost - b.cost)[0]?.part;
}

export type EnginePart = EngineAnswer["parts"][number];
