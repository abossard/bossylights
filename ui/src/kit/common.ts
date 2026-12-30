// What every primitive of the kit shares (issue #102).
// A primitive is a view: props in, a gesture out through a callback. It imports no engine and keeps no state
// of the show. The screen that uses it turns the gesture into a command.

/**
 * Whose colour a fill is. One prop on every primitive, never decoration (DESIGN.md, the Row Colour Rule).
 *
 * | colour    | means                                   |
 * |-----------|-----------------------------------------|
 * | plain     | nothing special                         |
 * | paper     | now, or the one main action             |
 * | manual    | your hands                              |
 * | show      | the show                                |
 * | autopilot | the autopilot                           |
 * | danger    | blackout, recording, trouble            |
 */
export type Colour = "plain" | "paper" | "manual" | "show" | "autopilot" | "danger";

export const COLOURS: readonly Colour[] = ["plain", "paper", "manual", "show", "autopilot", "danger"];

/**
 * What a lamp can say on top of the colours. A lamp only, never a fill (owner's review of the catalog, #102).
 *
 * | signal | means                    |
 * |--------|--------------------------|
 * | mute   | ready, not in effect yet |
 * | ok     | connected, all is well   |
 * | warn   | look here: it is trying  |
 */
export type Signal = Colour | "mute" | "ok" | "warn";

/**
 * | state | means                              | look                                   |
 * |-------|------------------------------------|----------------------------------------|
 * | off   | not in effect                      | outline. A lamp is a dashed ring, its name struck |
 * | ready | will be in effect when LIVE goes on | outline. A lamp is a mute ring, "Ready" |
 * | on    | in effect now                      | filled in its colour. A lamp is solid, "On" |
 */
export type ToggleState = "off" | "ready" | "on";

/** A lamp's shape, the word under its name and what a screen reader hears after the name. Ready and On differ in shape and word, not only in fill (#194). */
export interface LampLook {
  fill: "solid" | "outline" | "dashed";
  word: string;
  says: string;
}

const LAMPS: Readonly<Record<ToggleState, Readonly<LampLook>>> = Object.freeze({
  off: Object.freeze({ fill: "dashed", word: "", says: "Off" }),
  ready: Object.freeze({ fill: "outline", word: "Ready", says: "Ready, starts with LIVE" }),
  on: Object.freeze({ fill: "solid", word: "On", says: "On" }),
});

export const lampOf = (state: ToggleState): Readonly<LampLook> => LAMPS[state];

/**
 * How a thing stands in its place. Item and Block share it.
 *
 * | state  | means                                    | look                 |
 * |--------|------------------------------------------|----------------------|
 * | plain  | there                                    |                      |
 * | picked | this one: open, selected                 | paper                |
 * | lifted | being dragged                            | paper outline        |
 * | dashed | not now: planned, waiting, changing      | dashed outline       |
 * | clash  | it overlaps another one                  | a red bar            |
 */
export type Standing = "plain" | "picked" | "lifted" | "dashed" | "clash";

/** What every primitive that can be pressed takes. */
export interface Pressable {
  /**
   * Why it cannot be pressed now. Its own words are shown under its label: a control never goes off without its reason.
   * `{ by }`: a line outside it says why, such as the one banner of a lost engine (#433). Then the line under its label stays as it is, and the control keeps its size.
   * Off, it keeps its Tab stop, says it is off and why (`offSays`), and a press, a key or a drag does nothing (#432).
   */
  off?: Off;
  /** It changes only the screen, so it works with the engine gone too. */
  local?: boolean;
  /** A hardware control is mapped to it: a 9 px paper square in its corner. */
  mapped?: boolean;
  /** What Learn gives to a control of the MIDI controller, as a text that the kit only keeps on the control. */
  learn?: string;
}

/** Why a control is off: its own words, or `by`, the id of a line outside it that says why. */
export type Off = string | { by: string };

/** `{ off }` when there is a reason, nothing when there is none: an optional prop is left out, never undefined. */
export const offWith = (reason: Off | undefined): { off?: Off } => (reason === undefined ? {} : { off: reason });
/** What an off control says besides its name: that it is off, and why (`reason`: the id of its own line). Nothing when it is not off. */
export const offSays = (off: Off | undefined, reason: string): { "aria-disabled"?: true; "aria-describedby"?: string } =>
  off === undefined ? {} : { "aria-disabled": true, "aria-describedby": typeof off === "string" ? reason : off.by };
/** The line under a control: its own reason when it is off, else `on`. */
export const lineUnder = (off: Off | undefined, on?: string): string | undefined => (typeof off === "string" ? off : on);
/** The reasons a control is off, as it says them under itself: the given ones that are not empty, each once, in order. */
export const saidOnce = (reasons: readonly (string | undefined)[]): string[] => [...new Set(reasons.filter((r): r is string => r !== undefined && r !== ""))];

/** A colour of its own, as a light has it: each part from 0 to 65535. */
export interface OwnColour {
  red: number;
  green: number;
  blue: number;
}

/** How a control shows a colour of its own. */
export interface OwnLook {
  /** The colour: the fill of a control that is on. */
  fill: string;
  /** Black or white, the one that is easier to read on the fill: never less than 4.5 to 1. */
  text: string;
  /** The colour, mixed with white until it has 3 to 1 with the ground: the edge. Blue is dark on the desk, red stays red. */
  edge: string;
}

/** The parts of a colour of the screen, from 0 to 255. */
type Bytes = [red: number, green: number, blue: number];

/** The relative luminance (WCAG 2.2). */
const luminance = (colour: Bytes): number => {
  const [red, green, blue] = colour.map((part) => (part / 255 <= 0.04045 ? part / 255 / 12.92 : ((part / 255 + 0.055) / 1.055) ** 2.4)) as Bytes;
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
};

/** The contrast of a colour with a ground (WCAG 2.2). */
const contrast = (colour: Bytes, ground: Bytes): number => {
  const [low, high] = [luminance(colour), luminance(ground)].sort((a, b) => a - b) as [number, number];
  return (high + 0.05) / (low + 0.05);
};

const BLACK: Bytes = [0, 0, 0];
const WHITE: Bytes = [255, 255, 255];
/** The lighter ground beside an edge: `--s1`, the ground of a cell. */
const GROUND: Bytes = [38, 35, 31];

const mixed = (colour: Bytes, white: number): Bytes => colour.map((part) => Math.round(part + (255 - part) * white)) as Bytes;
const css = (colour: Bytes): string => `rgb(${colour.join(" ")})`;

/** The fill, the text and the edge of a control with the colour `own`. */
export function ownLook({ red, green, blue }: OwnColour): OwnLook {
  const fill = [red, green, blue].map((part) => Math.round(part / 257)) as Bytes;
  let white = 0;
  while (contrast(mixed(fill, white), GROUND) < 3) white += 0.05;
  return { fill: css(fill), text: css(contrast(BLACK, fill) >= contrast(WHITE, fill) ? BLACK : WHITE), edge: css(mixed(fill, white)) };
}

/** The colour `own` as the variables that the kit reads: `--own`, `--own-text` and `--own-edge`. None when there is no colour. */
export const ownStyle = (own: OwnColour | undefined): Record<string, string> => {
  if (own === undefined) return {};
  const { fill, text, edge } = ownLook(own);
  return { "--own": fill, "--own-text": text, "--own-edge": edge };
};

/** "Chase L-R" must not break at its hyphen. */
export const unbroken = (text: string) => text.replace(/-/g, "‑");

/** A value kept inside 0 to 100, in whole steps. */
export const level = (value: number) => scaled(value, 100);
/** A value on a range from 0 to `most`: rounded, kept inside. */
export const scaled = (value: number, most: number) => Math.max(0, Math.min(most, Math.round(value)));

/** Where a pointer is inside a box, as 0 to 100 from the left and from the bottom. */
export function placeIn(box: { left: number; top: number; width: number; height: number }, x: number, y: number): { across: number; up: number } {
  return {
    across: box.width > 0 ? level(((x - box.left) / box.width) * 100) : 0,
    up: box.height > 0 ? level((1 - (y - box.top) / box.height) * 100) : 0,
  };
}

/** Where a pointer is on a wheel: `around` 0 to 100 clockwise from the top, `out` 0 in the middle to 100 at the rim and beyond it. */
export function wheelAt(box: { left: number; top: number; width: number; height: number }, x: number, y: number): { around: number; out: number } {
  const rx = box.width / 2;
  const ry = box.height / 2;
  if (rx <= 0 || ry <= 0) return { around: 0, out: 0 };
  const dx = (x - box.left - rx) / rx;
  const dy = (y - box.top - ry) / ry;
  // The middle has no direction: it reads as the top.
  const turn = dx === 0 && dy === 0 ? 0 : (Math.atan2(dx, -dy) / (2 * Math.PI) + 1) % 1;
  return { around: level(turn * 100) % 100, out: level(Math.hypot(dx, dy) * 100) };
}

/** Where a value sits on a wheel: percent of its box, from the left and from the top. */
export function wheelSpot(around: number, out: number): { left: number; top: number } {
  const angle = (around / 100) * 2 * Math.PI;
  return { left: Math.round(50 + (out / 2) * Math.sin(angle)), top: Math.round(50 - (out / 2) * Math.cos(angle)) };
}

/** The colour of a place on the colour wheel: the hue around, white in the middle, full at the rim. */
export const wheelColour = (around: number, out: number): string => `hsl(${Math.round(around * 3.6)} 100% ${Math.round(100 - out / 2)}%)`;

/** A colour with its parts in percent. */
export interface PercentColour {
  red: number;
  green: number;
  blue: number;
}
/** The colour at a place of the colour wheel, in percent: the full colour at the rim, white in the middle. */
export function colourAt(around: number, out: number): PercentColour {
  const part = (offset: number) => { const k = (offset + around * 0.06) % 6; return level(100 - out * Math.max(0, Math.min(k, 4 - k, 1))); };
  return { red: part(5), green: part(3), blue: part(1) };
}
/** Where a colour is on the wheel. White and black have no hue, so they keep the hue of `was`. */
export function spotOf({ red, green, blue }: PercentColour, was: { around: number; out: number }): { around: number; out: number } {
  const [most, least] = [Math.max(red, green, blue), Math.min(red, green, blue)];
  const wide = most - least;
  if (wide <= 0) return { around: was.around, out: 0 };
  const sixth = most === red ? ((green - blue) / wide + 6) % 6 : most === green ? (blue - red) / wide + 2 : (red - green) / wide + 4;
  return { around: level((sixth / 6) * 100) % 100, out: level((wide / most) * 100) };
}

/**
 * Where a drag puts a fader: the value it had when the finger went down, moved by the distance (#435).
 * `dy`: px moved, down is +. `travel`: how far the thumb can go, so it stays under the finger.
 */
export const dragged = (start: number, dy: number, travel: number, most: number): number => (travel > 0 ? scaled(start - (dy * most) / travel, most) : start);

/** The px a fader is scrolled for one step: a mouse notch. */
export const WHEEL_STEP = 100;

/**
 * How far a wheel event moves towards "more", in px. A line is a third of a notch, a page a notch.
 * `inverted`: natural scrolling (WebKit tells it). Then the thumb still follows the fingers.
 */
export function wheelUp(deltaY: number, deltaMode: number, inverted: boolean): number {
  const px = deltaMode === 1 ? (deltaY * WHEEL_STEP) / 3 : deltaMode === 2 ? deltaY * WHEEL_STEP : deltaY;
  return inverted ? px : 0 - px;
}

/** A wheel that rested this long starts again: its first event is one step, however small (a slow notch on macOS is a few px). */
export const WHEEL_PAUSE_MS = 200;

/**
 * Wheel px add up: one step per notch. A change of direction drops what was left over.
 * `pausedMs`: the time since the last wheel event. After a pause the first event is one step on its own.
 */
export function wheeled(rest: number, up: number, pausedMs: number): { steps: number; rest: number } {
  if (pausedMs >= WHEEL_PAUSE_MS) return { steps: Math.sign(up) || 0, rest: 0 };
  const sum = (Math.sign(rest) === -Math.sign(up) ? 0 : rest) + up;
  const steps = Math.trunc(sum / WHEEL_STEP) || 0;
  return { steps, rest: sum - steps * WHEEL_STEP };
}

/** What an arrow key does to a value: 1 a press, 10 with Shift or a page key, the ends with Home and End. */
export function keyStep(key: string, shift: boolean): number | "start" | "end" | undefined {
  const by = shift ? 10 : 1;
  switch (key) {
    case "ArrowUp":
    case "ArrowRight":
      return by;
    case "ArrowDown":
    case "ArrowLeft":
      return -by;
    case "PageUp":
      return 10;
    case "PageDown":
      return -10;
    case "Home":
      return "start";
    case "End":
      return "end";
    default:
      return undefined;
  }
}

/** Which way an arrow key goes in a group of choices: 1 on, -1 back, 0 for any other key. */
const arrowBy = (key: string): number => (key === "ArrowRight" || key === "ArrowDown" ? 1 : key === "ArrowLeft" || key === "ArrowUp" ? -1 : 0);

/** The option an arrow key moves to in a group of choices. It wraps around. */
export function neighbour<T>(options: readonly T[], selected: T, key: string): T | undefined {
  const at = options.indexOf(selected);
  const by = arrowBy(key);
  if (by === 0 || options.length === 0) return undefined;
  return options[(Math.max(at, 0) + by + options.length) % options.length];
}

/**
 * The open option an arrow key moves to from `from`, in the order of `names`, over the ones that are off. It wraps around.
 * `from` may be off itself: the focus stays on an option that goes off (#432).
 */
export function nextOpen(names: readonly string[], open: readonly string[], from: string, key: string): string | undefined {
  const by = arrowBy(key);
  if (by === 0 || open.length === 0) return undefined;
  const at = names.indexOf(from);
  const start = at >= 0 ? at : by > 0 ? -1 : names.length;
  for (let i = 1; i <= names.length; i++) {
    const name = names[(((start + by * i) % names.length) + names.length) % names.length];
    if (name !== undefined && open.includes(name)) return name;
  }
  return undefined;
}

/**
 * The one option of a group with the Tab stop: the picked one while it is open, else the first open one.
 * With nothing open the group keeps one stop on the picked one and says why (#432, the owner's Q4).
 */
export function stopOf(names: readonly string[], open: readonly string[], picked: string): string | undefined {
  if (open.includes(picked)) return picked;
  return open[0] ?? (names.includes(picked) ? picked : names[0]);
}
