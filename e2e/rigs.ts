// The rigs of the workflow tests (THEATRE-RIG): the garage rig, and a theatre rig that is very different. A test with the tag @BOTH-RIGS runs one time on each:
// the project `theatre` of `playwright.config.ts` runs it again. Such a test takes `rig` and gets each name, place and value of a fixture from it.
// The values are written by hand from the fixture files. No value comes from the engine.
import type { Panel } from "../ui/src/engine-api";
import { copyFileSync, mkdirSync, symlinkSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import type { Locator } from "@playwright/test";
import { query, send } from "./api";
import { litOf, type Lit } from "./delta";
import { expect, GARAGE, test as base } from "./engine";

/** A turn of a head: the name of its coarse channel in its fixture type, its travel in degrees, and the channels of its coarse byte and its fine byte. */
type Turn = { name: string; degrees: number; coarse: string; fine: string };

/** The pan and tilt bytes of a fixture at the degrees of the position tests: at `drums`, the positions of the palette Drums, and at `moved`, its new positions. */
type Aim = { drums: Lit; moved: Lit };

/** The colour channels of a light at a colour of red, green and blue. */
type Mix = (red: number, green: number, blue: number) => Lit;

/** The fine byte of a 16-bit dimmer at full, after 0 to 3 masters at 50%: the coarse bytes are 255, 128, 64 and 32, and the words are 0xFFFF, 0x8080, 0x4081 and 0x2061. A dimmer at 0 has 0. */
const FINE = { 0: 0, 32: 97, 64: 129, 128: 128, 255: 255 };
/** The coarse byte of a dimmer at full after its masters. */
export type Level = keyof typeof FINE;
/** The channels of 8-bit dimmers at a level. */
const under8 = (...channels: string[]) => (level: Level): Lit => (level ? Object.fromEntries(channels.map((channel) => [channel, level])) : {});
/** The channels of a 16-bit dimmer at a level. */
const under16 = (coarse: string, fine: string) => (level: Level): Lit => (level ? { [coarse]: level, [fine]: FINE[level] } : {});

/** The channels of `count` pixels, `step` channels apart from `universe`/`address` on, each with `values`. A pixel can run over the end of a universe. */
const pixels = (universe: number, address: number, count: number, step: number, values: number[]): Lit =>
  litOf(universe, Array.from({ length: address - 1 + count * step }, (_, at) => (at < address - 1 ? 0 : (values[(at - address + 1) % step] ?? 0))));

export type Rig = {
  /** The show file of the rig. */
  file: string;
  /** The universes with fixtures that a test changes: the run of its output. */
  universes: number[];
  /** The output at rest. */
  rest: Lit;
  /** The output at rest with Blackout on. Blackout also closes each shutter that has a Closed range (`crates/rig/tests/library.rs`: a shutter follows Blackout). */
  dark: Lit;
  /** The numbers of the fixtures that run over the end of a universe. */
  over: number[];
  /** The stored groups of the rig, in their order. */
  groups: string[];
  /** A free place for a fixture that a test adds. */
  free: { universe: number; address: number };
  /** A moving head with a colour wheel: the dimmer channels at 100% and at 50%, its turns, and its channels at the colours of the palette tests (A 20). */
  head: { name: string; full: Lit; half: Lit; under: (level: Level) => Lit; pan: Turn; tilt: Turn; aim: Aim; paint: { orange: Lit; green: Lit; blue: Lit } };
  /** A fixture with a dimmer and no colour. `channel` is the name of its first channel in its fixture type. */
  dimmer: { name: string; channel: string; full: Lit; half: Lit; under: (level: Level) => Lit };
  /** A moving light that mixes its colour. `second` is a fixture of the same type, which a test adds at `free`: its values at rest, and at 60° pan and 50° tilt. */
  colour: { name: string; full: Lit; under: (level: Level) => Lit; mix: Mix; aim: Aim; second: { maker: string; model: string; mode: string; rest: Lit; aim: Lit; mix: Mix } };
  /** A light that mixes its colour and has no dimmer. */
  bare: { name: string; mix: Mix };
  /** A light that mixes its colour, in a universe that no output of a test sends. */
  unsent: { name: string };
};

export const RIGS = {
  /** The garage rig (Q58). */
  garage: {
    file: GARAGE,
    universes: [1],
    // The colour macro of the Mover.
    rest: { "1/1": 128, "1/3": 128, "1/21": 5, "1/31": 128, "1/33": 96 },
    dark: { "1/21": 5 },
    over: [],
    groups: [],
    free: { universe: 1, address: 100 },
    // The Mover has two dimmer channels: Spot at 1/6 and Wash at 1/14.
    head: {
      name: "Mover",
      full: { "1/6": 255, "1/14": 255 },
      half: { "1/6": 128, "1/14": 128 },
      under: under8("1/6", "1/14"),
      pan: { name: "Pan", degrees: 540, coarse: "1/1", fine: "1/2" },
      tilt: { name: "Tilt", degrees: 190, coarse: "1/3", fine: "1/4" },
      // 500° pan and 150° tilt, and then 50° pan and 30° tilt (A 9).
      aim: { drums: { "1/1": 237, "1/2": 9, "1/3": 202, "1/4": 26 }, moved: { "1/1": 23, "1/2": 180, "1/3": 40, "1/4": 108 } },
      // The colour wheel of the Spot at 1/8, and the colour of the Wash from 1/16 on.
      paint: { orange: { "1/8": 36, "1/16": 255, "1/17": 153 }, green: { "1/8": 54, "1/17": 255 }, blue: { "1/8": 72, "1/18": 255 } },
    },
    dimmer: { name: "UV wash", channel: "Dimmer", full: { "1/27": 255 }, half: { "1/27": 128 }, under: under8("1/27") },
    // The 10 LEDs of the Ball have red at 1/38 and then each 4 channels. A second Beam Ball at 1/100 has its LEDs from 1/107 on.
    colour: {
      name: "Ball",
      full: { "1/36": 255 },
      under: under8("1/36"),
      mix: (red, green, blue) => pixels(1, 38, 10, 4, [red, green, blue]),
      // 40° pan and 330° tilt, and then 520° pan and 20° tilt. The fixed positions of its tilt are the bytes 0 to 191.
      aim: { drums: { "1/31": 18, "1/32": 246, "1/33": 175, "1/34": 255 }, moved: { "1/31": 246, "1/32": 132, "1/33": 10, "1/34": 171 } },
      second: { maker: "Stairville", model: "Beam Ball 100 Quad LED", mode: "49-Channel", rest: { "1/100": 128, "1/102": 96 }, aim: { "1/100": 28, "1/101": 114, "1/102": 26, "1/103": 170 }, mix: (red, green, blue) => pixels(1, 107, 10, 4, [red, green, blue]) },
    },
    bare: { name: "Strobe", mix: (red, green, blue) => pixels(1, 81, 1, 3, [red, green, blue]) },
    unsent: { name: "LED Matrix line 1" },
  },
  /**
   * The theatre rig (D3): fixtures that run over the end of a universe, 16-bit dimmers, rest values that are not 0, a universe 1 with no fixture, and fixture numbers with gaps.
   * Front spot is 21 at 2/504 to 3/13, Stalls 7 at 4/100 to 4/105, Profile 34 at 3/300 to 3/341, and Cyc 12, 30 RGB pixels, at 3/470 to 4/47. The group House has Stalls.
   * Border 45, 30 RGB pixels, is at 5/1 to 5/90: no output of a test sends universe 5.
   */
  theatre: {
    file: "e2e/theatre.bossylights",
    universes: [2, 3, 4],
    rest: {
      // Front spot: its shutter is open.
      "2/511": 32,
      // Profile: Pan and Tilt in the middle, the shutter open, Zoom and Focus in the middle, the colour wheel on Open, and the blades not turned.
      "3/300": 128, "3/302": 128, "3/306": 11, "3/309": 128, "3/311": 128, "3/313": 1, "3/340": 128,
    },
    // The shutters of the Front spot at 2/511 and of the Profile at 3/306 are closed.
    dark: { "3/300": 128, "3/302": 128, "3/309": 128, "3/311": 128, "3/313": 1, "3/340": 128 },
    over: [21, 12],
    groups: ["House"],
    free: { universe: 4, address: 200 },
    // One 16-bit dimmer: the coarse byte is the last channel of universe 2, and the fine byte is the first channel of universe 3. 50% is the word 0x8000, so the fine byte is 0.
    head: {
      name: "Front spot",
      full: { "2/512": 255, "3/1": 255 },
      half: { "2/512": 128 },
      under: under16("2/512", "3/1"),
      pan: { name: "Pan Movement", degrees: 630, coarse: "2/504", fine: "2/505" },
      tilt: { name: "Tilt Movement", degrees: 270, coarse: "2/506", fine: "2/507" },
      // The same degrees as on the garage rig, with the travel of the Front spot.
      aim: { drums: { "2/504": 203, "2/505": 44, "2/506": 142, "2/507": 56 }, moved: { "2/504": 20, "2/505": 81, "2/506": 28, "2/507": 114 } },
      // The colour wheel at 2/508, in the middle of the range of each colour.
      paint: { orange: { "2/508": 18 }, green: { "2/508": 32 }, blue: { "2/508": 39 } },
    },
    dimmer: {
      name: "Stalls",
      channel: "Ch1 Dimmer",
      full: { "4/100": 255, "4/101": 255, "4/102": 255, "4/103": 255, "4/104": 255, "4/105": 255 },
      half: { "4/100": 128, "4/101": 128, "4/102": 128, "4/103": 128, "4/104": 128, "4/105": 128 },
      under: under8("4/100", "4/101", "4/102", "4/103", "4/104", "4/105"),
    },
    // The Profile mixes with cyan, magenta and yellow from 3/315 on. A second Rivale Profile at 4/200 has them from 4/215 on.
    colour: {
      name: "Profile",
      full: { "3/307": 255, "3/308": 255 },
      under: under16("3/307", "3/308"),
      mix: (red, green, blue) => pixels(3, 315, 1, 3, [255 - red, 255 - green, 255 - blue]),
      aim: { drums: { "3/300": 16, "3/301": 65, "3/302": 156, "3/303": 113 }, moved: { "3/300": 211, "3/301": 76, "3/302": 9, "3/303": 123 } },
      second: {
        maker: "Ayrton",
        model: "Rivale Profile",
        mode: "Standard",
        rest: { "4/200": 128, "4/202": 128, "4/206": 11, "4/209": 128, "4/211": 128, "4/213": 1, "4/240": 128 },
        aim: { "4/200": 24, "4/201": 97, "4/202": 23, "4/203": 180 },
        mix: (red, green, blue) => pixels(4, 215, 1, 3, [255 - red, 255 - green, 255 - blue]),
      },
    },
    bare: { name: "Cyc", mix: (red, green, blue) => pixels(3, 470, 30, 3, [red, green, blue]) },
    unsent: { name: "Border" },
  },
} satisfies Record<string, Rig>;

export type RigName = keyof typeof RIGS;

/** Bytes by the channel of a fixture, from 1. */
export type Bytes = Record<number, number>;

/**
 * The states of the rig walk: `rest`; `full`, Intensity 100%; `red`, then the palette Red; `half`, then the Grand Master at 50%; `dark`, `red` in Blackout.
 * A light with no dimmer is dark in `full`: it has no colour yet. A wheel stays on red in `dark`.
 */
export type Held = "rest" | "full" | "red" | "half" | "dark";

/**
 * What a mode sends in each state, by hand from its `.qxf` file: each channel that is not 0 at rest. `full` has the changes from `rest`, `red` those from `full`, and `half` and `dark` those from `red`.
 * `type` is the maker, the model and the mode, `file` the fixture file when its name is not that of the maker and the model, `panel` the columns and rows of an RGB panel, and `size` the count of channels.
 * `turn` has the pan and the tilt of its heads. `grid` has the columns and rows of its pixels, the channel of the first one, and the channels of a pixel.
 */
type Chart = ({ type: [maker: string, model: string, mode: string]; file?: string; panel?: undefined } | { panel: [columns: number, rows: number]; type?: undefined; file?: undefined }) & { size: number; turn?: { pan?: Axis; tilt: Axis }; grid?: Grid } & Record<Held, Bytes>;
/** A pan or a tilt: its travel in degrees, and the coarse channel of each head, with its fine channel when it has one. */
type Axis = { degrees: number; at: Array<[coarse: number, fine?: number]> };
/** The pixels of a fixture, row by row from the first one at the top left. With `white` a pixel has a white after its red, green and blue. */
type Grid = { columns: number; rows: number; first: number; step: number; white?: true };

/** `count` channels at `value`, `step` channels apart from `first` on. */
const each = (first: number, count: number, step: number, value: number): Bytes => Object.fromEntries(Array.from({ length: count }, (_, at) => [first + at * step, value]));

const CHARTS = {
  // The shutter of the LEDs dims from 0 to 127. The lasers at 7 and 8, the White Strobe and the UV Strobe are other lamps: they stay at 0. The UV at 4 has its own fader.
  gigBar: { type: ["Chauvet", "GigBAR 2", "11-channel"], size: 11, rest: {}, full: { 5: 127 }, red: { 1: 255 }, half: { 5: 64 }, dark: { 5: 0 } },
  // A laser with LEDs: only Channels sets it.
  loungeLaser: { type: ["JB Systems", "Lounge Laser DMX", "7-Channel"], size: 7, rest: {}, full: {}, red: {}, half: {}, dark: {} },
  par: { type: ["Eurolite", "LED PAR 56 RGB DMX", "5 Channels"], size: 5, rest: {}, full: { 4: 255 }, red: { 1: 255 }, half: { 4: 128 }, dark: { 4: 0 } },
  // No dimmer: the desk dims the colour.
  smallPar: { type: ["Eurolite", "LED PAR 56 RGB DMX", "3 Channels"], size: 3, rest: {}, full: {}, red: { 1: 255 }, half: { 1: 128 }, dark: { 1: 0 } },
  // The dimmer runs down: 8 is 100% and 134 is 0%. Below 8 it is closed, and above 134 it is a strobe. The colour macro stays in the middle of its range "No function", 0 to 7.
  easyMove: { type: ["Varytec", "Easy Move LED XS Wash", "12 channels"], size: 12, turn: { pan: { degrees: 540, at: [[1, 2]] }, tilt: { degrees: 270, at: [[3, 4]] } }, rest: { 6: 134, 10: 3 }, full: { 6: 8 }, red: { 7: 255 }, half: { 6: 71 }, dark: { 6: 134 } },
  // 4 heads, each with red at 5, 13, 21 and 29. The strobe at 33 is open at 0.
  eventBar: { type: ["American DJ", "Event Bar Q4", "34 Channel Mode (v2.0)"], size: 34, turn: { pan: { degrees: 360, at: [[1, 2], [9, 10], [17, 18], [25, 26]] }, tilt: { degrees: 270, at: [[3, 4], [11, 12], [19, 20], [27, 28]] } }, rest: {}, full: { 34: 255 }, red: each(5, 4, 8, 255), half: { 34: 128 }, dark: { 34: 0 } },
  // Only UV: the UV is the intensity, and the palette Red does not change it.
  uvCannon: { type: ["American DJ", "UV COB Cannon", "1 Channel"], size: 1, rest: {}, full: { 1: 255 }, red: {}, half: { 1: 128 }, dark: { 1: 0 } },
  // Only the shutter makes this head dark: 0 is closed and 4 is open. It has no 50%. Red is 35 to 39 on the wheel.
  mhX25: { type: ["Stairville", "MH-X25", "6 Ch"], size: 6, turn: { pan: { degrees: 540, at: [[1]] }, tilt: { degrees: 270, at: [[2]] } }, rest: {}, full: { 4: 4 }, red: { 3: 37 }, half: {}, dark: { 4: 0 } },
  // The dimmer is 40 to 128 on the shutter. The wheel has names and no colour values: Red is 112 to 127.
  tmh155: { type: ["Eurolite", "TMH-155", "8bit"], size: 6, turn: { pan: { degrees: 360, at: [[1]] }, tilt: { degrees: 250, at: [[2]] } }, rest: { 6: 40 }, full: { 6: 128 }, red: { 3: 119 }, half: { 6: 84 }, dark: { 6: 40 } },
  dimmerPack: { type: ["Proel", "Analogue Dimmer 6Ch", "6Ch Mode"], size: 6, rest: {}, full: each(1, 6, 1, 255), red: {}, half: each(1, 6, 1, 128), dark: each(1, 6, 1, 0) },
  // The shutter at 1 is open from 20 on, and closed at 0. The wheel at 9 stays on "Open. RGBW color mixing enabled", 0 to 9.
  macAura: { type: ["Martin", "MAC Aura", "Standard"], size: 14, turn: { pan: { degrees: 539, at: [[4, 5]] }, tilt: { degrees: 231, at: [[6, 7]] } }, rest: { 1: 20, 9: 4 }, full: { 2: 255 }, red: { 10: 255 }, half: { 2: 128 }, dark: { 1: 0, 2: 0 } },
  // The file has the tilt in the middle: 127 and 255. The file gives the dimmer at 3 for the full light, also for the plate at 8 to 11.
  jdc1: { type: ["GLP", "JDC1", "Easy 11-channel"], size: 11, turn: { tilt: { degrees: 185, at: [[1, 2]] } }, rest: { 1: 127, 2: 255 }, full: { 3: 255 }, red: { 8: 255 }, half: { 3: 128 }, dark: { 3: 0 } },
  // The amber at 5 has its own fader.
  flatPro: { type: ["Cameo", "FLAT PRO 7", "5 Channel RGBWA"], size: 5, rest: {}, full: {}, red: { 1: 255 }, half: { 1: 128 }, dark: { 1: 0 } },
  // Only cool and warm white beside a dimmer: no colour sets them, so they stay at full and the dimmer makes the light.
  whiteCannon: { type: ["American DJ", "COB Cannon Wash DW", "3 Channel"], size: 3, rest: { 1: 255, 2: 255 }, full: { 3: 255 }, red: {}, half: { 3: 128 }, dark: { 3: 0 } },
  // The shutter at 8 is open from 32 on, and closed at 0. A 16-bit dimmer: a master at 50% gives the word 0x8080. Red is 8 to 14 on the wheel.
  focusSpot: { type: ["American DJ", "Focus Spot 4Z", "22 Channel"], size: 22, turn: { pan: { degrees: 630, at: [[1, 2]] }, tilt: { degrees: 270, at: [[3, 4]] } }, rest: { 8: 32 }, full: { 9: 255, 10: 255 }, red: { 5: 11 }, half: { 9: 128, 10: 128 }, dark: { 8: 0, 9: 0, 10: 0 } },
  // Pan, Tilt, Zoom, Focus and the turn of the blades in the middle, the shutter open, the wheel on Open. It mixes with cyan, magenta and yellow from 16 on.
  rivale: { type: ["Ayrton", "Rivale Profile", "Standard"], size: 42, turn: { pan: { degrees: 630, at: [[1, 2]] }, tilt: { degrees: 540, at: [[3, 4]] } }, rest: { 1: 128, 3: 128, 7: 11, 10: 128, 12: 128, 14: 1, 41: 128 }, full: { 8: 255, 9: 255 }, red: { 17: 255, 18: 255 }, half: { 8: 128, 9: 128 }, dark: { 7: 0, 8: 0, 9: 0 } },
  // 16 pixels with red, green, blue and white, and no dimmer.
  freqMatrix: { type: ["American DJ", "FREQ Matrix Quad", "64 channel"], size: 64, grid: { columns: 4, rows: 4, first: 1, step: 4, white: true }, rest: {}, full: {}, red: each(1, 16, 4, 255), half: each(1, 16, 4, 128), dark: each(1, 16, 4, 0) },
  // 9 pixels with 1 dimmer at 30. The strobe at 31 is open at 0.
  core: { type: ["Chauvet", "CORE 3x3", "31-Channel"], size: 31, grid: { columns: 3, rows: 3, first: 1, step: 3 }, rest: {}, full: { 30: 255 }, red: each(1, 9, 3, 255), half: { 30: 128 }, dark: { 30: 0 } },
  // 12 pixels with 1 dimmer at 1. The strobe at 2 is open at 0 and closed from 6 on. The colour macro stays in the middle of "Colour off", 0 to 5: the pixels mix the colour.
  pixbar: { type: ["Cameo", "CLPIXBAR200PRO", "42-CH"], size: 42, grid: { columns: 12, rows: 1, first: 3, step: 3 }, rest: { 39: 2 }, full: { 1: 255 }, red: each(3, 12, 3, 255), half: { 1: 128 }, dark: { 1: 0, 2: 6 } },
  // 4 pixels with 1 dimmer at 18, and the file gives no layout. The strobe at 17 is open at 0. The amber at 4, 8, 12 and 16 has its own fader.
  megaBar: { type: ["American DJ", "Mega Bar RGBA", "18 Channel"], size: 18, grid: { columns: 4, rows: 1, first: 1, step: 4 }, rest: {}, full: { 18: 255 }, red: each(1, 4, 4, 255), half: { 18: 128 }, dark: { 18: 0 } },
  panel: { panel: [16, 16], size: 768, grid: { columns: 16, rows: 16, first: 1, step: 3 }, rest: {}, full: {}, red: each(1, 256, 3, 255), half: each(1, 256, 3, 128), dark: each(1, 256, 3, 0) },
  // No dimmer: the desk dims each LED. The amber at 5 and the UV at 6 have their own faders.
  hex: { type: ["American DJ", "12P Hex Pearl", "6 Channel Mode"], file: "American_DJ/American-DJ-12P-Hex.qxf", size: 6, rest: {}, full: {}, red: { 1: 255 }, half: { 1: 128 }, dark: { 1: 0 } },
  // Red, lime, amber, green, cyan, blue and indigo, and the dimmer at 8. The cyan at 5 is an LED and no filter. The strobe at 9 is open at 0.
  lustr: { type: ["ETC", "Source Four LED Series 2 Lustr", "Direct"], file: "ETC/ETC-s4-Lustr2.qxf", size: 10, rest: {}, full: { 8: 255 }, red: { 1: 255 }, half: { 8: 128 }, dark: { 8: 0 } },
  // Hue, saturation and value. The value is the intensity, and no palette sets the hue.
  colorado: { type: ["Chauvet", "COLORado 1 Quad Zoom Tour", "HSV"], size: 3, rest: {}, full: { 3: 255 }, red: {}, half: { 3: 128 }, dark: { 3: 0 } },
  // The shutter at 1 is open from 20 on, and closed at 0. The gobo index at 10, the zoom at 16, the focus at 18, pan and tilt in the middle, and the blades at 127. It mixes with cyan, magenta and yellow from 4 on. The blue filter at 7 is out at 0.
  encore: { type: ["Martin", "MAC Encore Performance", "WRM"], size: 38, turn: { pan: { degrees: 540, at: [[29, 30]] }, tilt: { degrees: 268, at: [[31, 32]] } }, rest: { 1: 20, 10: 128, 16: 128, 18: 128, 21: 127, 23: 127, 25: 127, 27: 127, 28: 127, 29: 128, 31: 128 }, full: { 2: 255, 3: 255 }, red: { 5: 255, 6: 255 }, half: { 2: 128, 3: 128 }, dark: { 1: 0, 2: 0, 3: 0 } },
  // The shutter at 1 is open from 8 on, and closed at 0. The colour temperature at 3 goes from 2000 K at 5 to 10000 K at 255, and 0 is no correction.
  p5: { type: ["SGM", "P-5", "6 Channel (CTC)"], size: 6, rest: { 1: 8 }, full: { 2: 255 }, red: { 4: 255 }, half: { 2: 128 }, dark: { 1: 0, 2: 0 } },
  // The shutter at 22 is open from 32 on, and closed at 0. Red is 64 on the wheel at 7.
  pointe: { type: ["Robe", "Pointe", "Main"], size: 24, turn: { pan: { degrees: 540, at: [[1, 2]] }, tilt: { degrees: 270, at: [[3, 4]] } }, rest: { 22: 32 }, full: { 23: 255, 24: 255 }, red: { 7: 64 }, half: { 23: 128, 24: 128 }, dark: { 22: 0, 23: 0, 24: 0 } },
  // The shutter at 12 is open from 4 on, and closed at 0. Red is 32 to 39 on the wheel at 6.
  spot375: { type: ["Chauvet", "Intimidator Spot 375Z IRC", "15 channel"], size: 15, turn: { pan: { degrees: 540, at: [[1, 2]] }, tilt: { degrees: 270, at: [[3, 4]] } }, rest: { 12: 4 }, full: { 11: 255 }, red: { 6: 35 }, half: { 11: 128 }, dark: { 11: 0, 12: 0 } },
  // The shutter at 7 is open from 32 on, and closed at 0. The nearest colour to red is Color 1, 10 to 19.
  beam5r: { type: ["Elation", "Platinum Beam 5R", "Basic"], size: 11, turn: { pan: { degrees: 540, at: [[1]] }, tilt: { degrees: 265, at: [[2]] } }, rest: { 7: 32 }, full: { 8: 255 }, red: { 3: 14 }, half: { 8: 128 }, dark: { 7: 0, 8: 0 } },
  // The RGB strip of the theatre rig: its show file has it.
  strip: { type: ["Generic", "RGB strip", "30 pixels"], size: 90, rest: {}, full: {}, red: each(1, 30, 3, 255), half: each(1, 30, 3, 128), dark: each(1, 30, 3, 0) },
} satisfies Record<string, Chart>;

/** The fixtures of 1 line of the patch: `quantity` fixtures with one chart, one after the other from `at` on. With more than 1, the desk adds a number to `name`. */
type Line = { name: string; chart: keyof typeof CHARTS; at: { universe: number; address: number }; quantity?: number };

/**
 * A rig of the rig walk (D3, RIG-VARIETY): the patch, the names of the fixtures in each group, the outputs with their universes, and the parts of the walk that it runs.
 * With `file` the engine opens this show file, which has the patch and the groups. A part that cannot run is a failure and not a skip.
 */
export type Walk = {
  file?: string;
  patch: Line[];
  groups: Record<string, string[]>;
  outputs: Array<{ kind: "Ddp" | "DmxUsbPro"; universes: number[] }>;
  parts: Array<"Light" | "Colour" | "Aim" | "Gobo" | "Many" | "Picture" | "Strobe">;
  /** The pairs of fixtures of the part Aim. */
  aims?: Array<[first: string, second: string]>;
  /** A strobe of a fixture on the channel that also dims it: its value, and in Beam the name of the channel and of the fader. */
  strobes?: Array<{ fixture: string; channel: number; value: number; of: string; fader: string }>;
  /** A laser, which has no fader in Beam. */
  laser?: string;
  /** The faders of Position while all fixtures are selected, each with its travel in degrees: those of the first selected fixture that has a pan or a tilt. */
  travel?: Record<string, number>;
};

/** The 300 lamps of the ceiling, by name. */
const LAMPS = [...Array.from({ length: 170 }, (_, at) => `Low ${at + 1}`), ...Array.from({ length: 130 }, (_, at) => `High ${at + 1}`)];

export const WALKS: Record<string, Walk> = {
  /** A mobile DJ with 1 DMX USB Pro and no group. Only this rig has lasers beside pars, a dimmer that runs down, 4 heads that each move in 1 fixture, and a lamp with only UV. */
  mobile: {
    patch: [
      { name: "GigBAR", chart: "gigBar", at: { universe: 1, address: 1 } },
      { name: "Par", chart: "par", at: { universe: 1, address: 21 }, quantity: 4 },
      { name: "Wash", chart: "easyMove", at: { universe: 1, address: 41 }, quantity: 2 },
      { name: "Bar", chart: "eventBar", at: { universe: 1, address: 80 } },
      { name: "UV", chart: "uvCannon", at: { universe: 1, address: 120 } },
      { name: "Laser", chart: "loungeLaser", at: { universe: 1, address: 121 } },
    ],
    groups: {},
    outputs: [{ kind: "DmxUsbPro", universes: [1] }],
    parts: ["Light", "Aim", "Strobe"],
    aims: [["Wash 1", "Bar"]],
    strobes: [
      { fixture: "GigBAR", channel: 5, value: 239, of: "Pars / Derby Shutter", fader: "Strobe slow-fast" },
      { fixture: "Wash 1", channel: 6, value: 239, of: "Dimmer/Strobe", fader: "Strobe speed (slow -> fast)" },
    ],
    laser: "Laser",
  },
  /** A small club with old lamps and 1 DMX USB Pro. Only this rig has no light that mixes a colour, a head that only a shutter makes dark, and a wheel with names and no colour value. */
  oldclub: {
    patch: [
      { name: "Moon", chart: "mhX25", at: { universe: 1, address: 1 }, quantity: 2 },
      { name: "Spot", chart: "tmh155", at: { universe: 1, address: 20 }, quantity: 2 },
    ],
    groups: { Heads: ["Moon 1", "Moon 2", "Spot 1", "Spot 2"] },
    outputs: [{ kind: "DmxUsbPro", universes: [1] }],
    parts: ["Light", "Colour", "Aim", "Strobe"],
    aims: [["Moon 1", "Spot 1"]],
    strobes: [{ fixture: "Spot 1", channel: 6, value: 243, of: "Shutter", fader: "Strobe slow to fast" }],
    travel: { Pan: 540, Tilt: 270 },
  },
  /** A band with hired lamps and 2 DMX USB Pro. Only this rig has types with different attributes in 1 group, with the dimmer pack first, a tilt with no pan, and a lamp with only whites. */
  rental: {
    patch: [
      { name: "Pack", chart: "dimmerPack", at: { universe: 1, address: 1 } },
      { name: "Aura", chart: "macAura", at: { universe: 1, address: 20 }, quantity: 2 },
      { name: "Strobe", chart: "jdc1", at: { universe: 1, address: 80 }, quantity: 2 },
      { name: "Flat", chart: "flatPro", at: { universe: 1, address: 110 }, quantity: 2 },
      { name: "White", chart: "whiteCannon", at: { universe: 1, address: 140 } },
      { name: "Focus Spot", chart: "focusSpot", at: { universe: 2, address: 1 } },
      { name: "Rivale", chart: "rivale", at: { universe: 2, address: 30 } },
    ],
    groups: { Front: ["Pack", "Aura 1", "Aura 2", "Strobe 1", "Strobe 2", "Flat 1", "Flat 2", "White", "Focus Spot", "Rivale"], Spots: ["Rivale", "Focus Spot"] },
    outputs: [
      { kind: "DmxUsbPro", universes: [1] },
      { kind: "DmxUsbPro", universes: [2] },
    ],
    parts: ["Light", "Colour", "Aim", "Gobo"],
    aims: [["Focus Spot", "Rivale"], ["Strobe 1", "Strobe 2"], ["Aura 1", "Strobe 1"]],
    travel: { Pan: 539, Tilt: 231 },
  },
  /** Hired lamps of 8 makers on 1 DMX USB Pro. Only this rig has UV beside amber, lime, cyan and indigo LEDs, a mode with only hue, the 2 directions of a colour temperature, 2 types with other prisms, and a frost with only on and off. The 375Z is the first one of the 2 with a prism. */
  hire: {
    patch: [
      { name: "Hex", chart: "hex", at: { universe: 1, address: 1 } },
      { name: "Lustr", chart: "lustr", at: { universe: 1, address: 11 } },
      { name: "COLORado", chart: "colorado", at: { universe: 1, address: 21 } },
      { name: "Encore", chart: "encore", at: { universe: 1, address: 31 } },
      { name: "P-5", chart: "p5", at: { universe: 1, address: 71 } },
      { name: "375Z", chart: "spot375", at: { universe: 1, address: 111 } },
      { name: "Pointe", chart: "pointe", at: { universe: 1, address: 81 } },
      { name: "Beam 5R", chart: "beam5r", at: { universe: 1, address: 131 } },
    ],
    groups: { Front: ["Encore", "P-5", "Hex"], Spots: ["375Z", "Pointe", "Beam 5R"] },
    outputs: [{ kind: "DmxUsbPro", universes: [1] }],
    parts: ["Light"],
  },
  /** A live act with 2 DDP outputs. Only this rig has pictures with rows, pixels with a shared dimmer, a file with pixels and no layout, a colour macro over pixels, and a panel over the end of a universe. */
  pixels: {
    patch: [
      { name: "Matrix", chart: "freqMatrix", at: { universe: 1, address: 1 }, quantity: 2 },
      { name: "Core", chart: "core", at: { universe: 1, address: 130 }, quantity: 2 },
      { name: "Pixbar", chart: "pixbar", at: { universe: 1, address: 200 }, quantity: 2 },
      { name: "Mega", chart: "megaBar", at: { universe: 1, address: 290 }, quantity: 2 },
      { name: "Left", chart: "panel", at: { universe: 2, address: 1 } },
      { name: "Right", chart: "panel", at: { universe: 4, address: 1 } },
    ],
    groups: { Matrices: ["Matrix 1", "Matrix 2"], Cores: ["Core 1", "Core 2"], Pixbars: ["Pixbar 1", "Pixbar 2"], Bars: ["Mega 1", "Mega 2"], Panels: ["Left", "Right"] },
    outputs: [
      { kind: "Ddp", universes: [1] },
      { kind: "Ddp", universes: [2, 3, 4, 5] },
    ],
    parts: ["Light", "Picture"],
  },
  /** A club with 300 lamps in the ceiling and 1 DDP output. Only this rig has more than 256 fixtures. */
  ceiling: {
    patch: [
      { name: "Low", chart: "smallPar", at: { universe: 1, address: 1 }, quantity: 170 },
      { name: "High", chart: "smallPar", at: { universe: 2, address: 1 }, quantity: 130 },
    ],
    groups: { All: LAMPS, Odd: LAMPS.filter((_, at) => at % 2 === 0), Even: LAMPS.filter((_, at) => at % 2 === 1) },
    outputs: [{ kind: "Ddp", universes: [1, 2] }],
    parts: ["Light", "Many"],
  },
  /** The theatre rig (`RIGS.theatre`) with its own show file. Border is in universe 5, which no output sends. */
  theatre: {
    file: RIGS.theatre.file,
    patch: [
      { name: "Front spot", chart: "focusSpot", at: { universe: 2, address: 504 } },
      { name: "Stalls", chart: "dimmerPack", at: { universe: 4, address: 100 } },
      { name: "Profile", chart: "rivale", at: { universe: 3, address: 300 } },
      { name: "Cyc", chart: "strip", at: { universe: 3, address: 470 } },
      { name: "Border", chart: "strip", at: { universe: 5, address: 1 } },
    ],
    groups: { House: ["Stalls"] },
    outputs: [{ kind: "Ddp", universes: RIGS.theatre.universes }],
    parts: ["Light"],
  },
};

/** The names of the fixtures of a rig, in the order of its patch. */
export const namesOf = ({ patch }: Pick<Walk, "patch">): string[] => patch.flatMap(({ name, quantity = 1 }) => (quantity === 1 ? [name] : Array.from({ length: quantity }, (_, at) => `${name} ${at + 1}`)));

/** The chart of the fixture `name` of `rig`. */
export const chartOf = ({ patch }: Walk, name: string): Chart => CHARTS[patch.find((line) => namesOf({ patch: [line] }).includes(name))!.chart];

/** The bytes of a pan and a tilt in degrees on each head of `chart`: an axis with 1 channel has the high byte of the 16-bit word. */
export function aimed({ turn }: Chart, at: { pan: number; tilt: number }): Bytes {
  const bytes = ({ degrees, at: heads }: Axis, to: number) => {
    const word = Math.round((to * 65535) / degrees);
    return heads.flatMap(([coarse, fine]): Array<[number, number]> => [[coarse, word >> 8], ...(fine === undefined ? [] : [[fine, word & 255] as [number, number]])]);
  };
  return Object.fromEntries([...(turn?.pan ? bytes(turn.pan, at.pan) : []), ...bytes(turn!.tilt, at.tilt)]);
}

/** The channels of the pixels of `chart` with the values that `paint` gives, when the fixture starts at the column `left` of the picture. */
export const painted = ({ grid }: Chart, left: number, paint: (x: number, y: number) => number[]): Bytes =>
  Object.fromEntries(Array.from({ length: grid!.columns * grid!.rows }, (_, at) => paint(left + (at % grid!.columns), Math.floor(at / grid!.columns)).map((value, part) => [grid!.first + at * grid!.step + part, value])).flat());

/** The full frame of each output of `rig` as the charts say: each fixture in the state `held`, or in its own state in `states`. The bytes of a fixture in `own` go over its chart. */
export function expected({ patch, outputs }: Walk, held: Held, own: Record<string, Bytes> = {}, states: Record<string, Held> = {}): number[][] {
  const space = new Array<number>(8 * 512).fill(0);
  for (const line of patch) {
    const { chart, at } = line;
    const { rest, full, red, half, dark, size }: Chart = CHARTS[chart];
    const bytes = { rest, full: { ...rest, ...full }, red: { ...rest, ...full, ...red }, half: { ...rest, ...full, ...red, ...half }, dark: { ...rest, ...full, ...red, ...dark } };
    for (const [copy, name] of namesOf({ patch: [line] }).entries()) for (const [channel, value] of Object.entries({ ...bytes[states[name] ?? held], ...own[name] })) space[(at.universe - 1) * 512 + at.address - 1 + copy * size + Number(channel) - 1] = value;
  }
  return outputs.map(({ universes }) => universes.flatMap((universe) => space.slice((universe - 1) * 512, universe * 512)));
}

/** Puts a link to the fixture file of each chart into the new folder `folder`: the fixture library of the engine. */
export function linkLibrary(folder: string) {
  mkdirSync(folder);
  const files = new Set(
    Object.values<Chart>(CHARTS).flatMap(({ type, file }) => (type === undefined || type[0] === "Generic" ? [] : [file ?? `${type[0].replaceAll(" ", "_")}/${type.slice(0, 2).join(" ").replaceAll(" ", "-")}.qxf`])),
  );
  for (const file of files) symlinkSync(resolve("fixtures/qlcplus", file), join(folder, basename(file)));
}

/** The wiring of the charts: row by row from the top left, with no free channel. */
export const ROW_BY_ROW: Panel["wiring"] = { corner: "TopLeft", wire: "Zigzag", along: "Rows", split: "Fill" };

/** Patches `rig` in a new show, with its groups. */
export async function patchWalk(engine: string, { patch, groups }: Walk) {
  for (const { name, chart, at, quantity = 1 } of patch) {
    const { type, panel }: Chart = CHARTS[chart];
    const command = type === undefined ? { PatchPanel: { name, panel: { columns: panel[0], rows: panel[1], color: "Rgb" as const, wiring: ROW_BY_ROW }, at, quantity } } : { PatchMany: { name, maker: type[0], model: type[1], mode: type[2], at, quantity } };
    expect(await send(engine, command), `the desk patches ${name}`).toHaveProperty("Patched");
  }
  const numbers = new Map((await query(engine)).patch.map(({ name, fixture }) => [name, fixture]));
  for (const [name, members] of Object.entries(groups)) {
    const command = { SetGroup: { name, members: members.map((member) => ({ Fixture: { fixture: numbers.get(member)! } })) } };
    expect(await send(engine, command), `the desk stores the group ${name}`).toBe("Accepted");
  }
}

/** Shows the grid of `universe` in the Patch: it fills the field "Universe" when this grid does not show. On the garage rig it does nothing. */
export async function showUniverse(patch: Locator, universe: number) {
  await expect(patch.getByRole("grid", { name: /^Universe \d+$/ })).toHaveCount(1);
  const grid = patch.getByRole("grid", { name: `Universe ${universe}`, exact: true });
  if ((await grid.count()) === 0) await patch.getByLabel("Universe", { exact: true }).fill(String(universe));
  await expect(grid).toHaveCount(1);
}

/** The test of `engine.ts` on the rig `on`: the engine opens a copy of the show file of this rig. */
export const test = base.extend<{ on: RigName; rig: Rig }>({
  on: ["garage", { option: true }],
  rig: async ({ on }, use) => use(RIGS[on]),
  show: async ({ on, rig }, use, testInfo) => {
    const show = testInfo.outputPath(`${on}.bossylights`);
    copyFileSync(rig.file, show);
    await use(show);
  },
  /** The desk keeps an output while a fixture runs over 2 of its universes. So these fixtures leave the patch of each engine before it stops its outputs. The desk keeps a fixture of a kept play, so Reveal comes first. */
  reopen: async ({ reopen, engine, rig }, use) => {
    const engines = [engine];
    await use(async (show) => {
      const last = engines.at(-1)!;
      if (rig.over.length > 0) expect(await send(last, { SetOtherEnd: { other_end: "Reveal" } })).toBe("Accepted");
      for (const fixture of rig.over) expect(await send(last, { Unpatch: { fixtures: [fixture] } })).toBe("Accepted");
      const opened = await reopen(show);
      engines.push(opened.engine);
      return opened;
    });
  },
});
