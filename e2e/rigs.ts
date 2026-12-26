// The rigs of the workflow tests (THEATRE-RIG): the garage rig, and a theatre rig that is very different. A test with the tag @BOTH-RIGS runs one time on each:
// the project `theatre` of `playwright.config.ts` runs it again. Such a test takes `rig` and gets each name, place and value of a fixture from it.
// The values are written by hand from the fixture files. No value comes from the engine.
import { copyFileSync } from "node:fs";
import type { Locator } from "@playwright/test";
import { send } from "./api";
import { litOf, type Lit } from "./delta";
import { expect, GARAGE, test as base } from "./engine";

/** A turn of a head: its travel in degrees, and the channels of its coarse byte and its fine byte. */
type Turn = { degrees: number; coarse: string; fine: string };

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
  universes: { first: number; count: number };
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
  /** A fixture with a dimmer and no colour. */
  dimmer: { name: string; full: Lit; half: Lit; under: (level: Level) => Lit };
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
    universes: { first: 1, count: 1 },
    // The colour macro of the Mover.
    rest: { "1/21": 5 },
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
      pan: { degrees: 540, coarse: "1/1", fine: "1/2" },
      tilt: { degrees: 190, coarse: "1/3", fine: "1/4" },
      // 500° pan and 150° tilt, and then 50° pan and 30° tilt (A 9).
      aim: { drums: { "1/1": 237, "1/2": 9, "1/3": 202, "1/4": 26 }, moved: { "1/1": 23, "1/2": 180, "1/3": 40, "1/4": 108 } },
      // The colour wheel of the Spot at 1/8, and the colour of the Wash from 1/16 on.
      paint: { orange: { "1/8": 36, "1/16": 255, "1/17": 153 }, green: { "1/8": 54, "1/17": 255 }, blue: { "1/8": 72, "1/18": 255 } },
    },
    dimmer: { name: "UV wash", full: { "1/27": 255 }, half: { "1/27": 128 }, under: under8("1/27") },
    // The 10 LEDs of the Ball have red at 1/38 and then each 4 channels. A second Beam Ball at 1/100 has its LEDs from 1/107 on.
    colour: {
      name: "Ball",
      full: { "1/36": 255 },
      under: under8("1/36"),
      mix: (red, green, blue) => pixels(1, 38, 10, 4, [red, green, blue]),
      // 40° pan and 330° tilt, and then 520° pan and 20° tilt. The fixed positions of its tilt are the bytes 0 to 191.
      aim: { drums: { "1/31": 18, "1/32": 246, "1/33": 175, "1/34": 255 }, moved: { "1/31": 246, "1/32": 132, "1/33": 10, "1/34": 171 } },
      second: { maker: "Stairville", model: "Beam Ball 100 Quad LED", mode: "49-Channel", rest: {}, aim: { "1/100": 28, "1/101": 114, "1/102": 26, "1/103": 170 }, mix: (red, green, blue) => pixels(1, 107, 10, 4, [red, green, blue]) },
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
    universes: { first: 2, count: 3 },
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
      pan: { degrees: 630, coarse: "2/504", fine: "2/505" },
      tilt: { degrees: 270, coarse: "2/506", fine: "2/507" },
      // The same degrees as on the garage rig, with the travel of the Front spot.
      aim: { drums: { "2/504": 203, "2/505": 44, "2/506": 142, "2/507": 56 }, moved: { "2/504": 20, "2/505": 81, "2/506": 28, "2/507": 114 } },
      // The colour wheel at 2/508, in the middle of the range of each colour.
      paint: { orange: { "2/508": 18 }, green: { "2/508": 32 }, blue: { "2/508": 39 } },
    },
    dimmer: {
      name: "Stalls",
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
      for (const fixture of rig.over) expect(await send(last, { Unpatch: { fixture } })).toBe("Accepted");
      const opened = await reopen(show);
      engines.push(opened.engine);
      return opened;
    });
  },
});
