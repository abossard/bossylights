// A rig of `WALKS` (`e2e/rigs.ts`) on the real desk, with a fake device at each output: for the tests of RIG-VARIETY and ALL-FADERS.
import { copyFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import type { Locator, Page } from "@playwright/test";
import { send } from "./api";
import { litOf } from "./delta";
import { expect, test } from "./engine";
import { programmerOf, selectFixture, showAttribute, useLayout } from "./layout";
import { expected, linkLibrary, namesOf, patchWalk, WALKS, type Bytes, type Held, type Walk } from "./rigs";
import { plugWidget } from "./widget";

/** The desk of a part of the rig walk. */
export type Desk = {
  rig: Walk;
  page: Page;
  engine: string;
  programmer: Locator;
  buttons: (row: "Groups" | "Fixtures", name: string) => Locator;
  advance: (ms: number) => Promise<unknown>;
  /** Checks the last frame of each device with the charts of `expected`. */
  expectHeld: (held: Held, why?: string, own?: Record<string, Bytes>, states?: Record<string, Held>) => Promise<void>;
  /** Runs `act`, and checks that each output goes to its new values in 1 frame, or that it has no change when `most` is 0. */
  inOneFrame: (act: () => Promise<void>, why: string, most?: 0 | 1) => Promise<void>;
  /** Selects all fixtures: the group with all of them, or each fixture. */
  selectAll: () => Promise<void>;
  /** Presses the colour palette `name`. */
  palette: (name: string) => Promise<void>;
};

/** The name of the serial number of the DMX USB Pro at output `output`. */
const serialOf = (output: number) => `EN00000${output}`;
/** In this time each output sends a frame: the slowest one has 44 frames a second. */
export const NEXT_FRAMES_MS = 2 * Math.ceil(1000 / 44);
/** The palettes of the rig walk. */
const PALETTES = { Red: { red: 65535, green: 0, blue: 0 }, Blue: { red: 0, green: 0, blue: 65535 } };

/** The test on the rig `walk`: a new show, or a copy of the show file of the rig, and a fixture library with only the types of the charts. */
export const onRig = test.extend<{ walk: string; desk: Desk }>({
  walk: ["mobile", { option: true }],
  ownFxScripts: "e2e/fx-scripts",
  library: async ({}, use, testInfo) => {
    const folder = testInfo.outputPath("library");
    linkLibrary(folder);
    await use(folder);
  },
  show: async ({ walk }, use, testInfo) => {
    const { file } = WALKS[walk];
    const show = testInfo.outputPath("walk.bossylights");
    if (file !== undefined) copyFileSync(file, show);
    await use(show);
  },
  /** The rig on the real desk, with a fake device at each output and the palettes Red and Blue. */
  desk: async ({ walk, page, engine, network, adapters, clock, frames }, use) => {
    const rig = WALKS[walk];
    const devices: string[] = [];
    for (const [at, { kind, first, count }] of rig.outputs.entries()) {
      const output = at + 1;
      const usb = kind === "DmxUsbPro";
      const device = usb ? await plugWidget(adapters, serialOf(output)) : await network.plug("Strip");
      devices.push(device.name);
      const to = usb ? { DmxUsbPro: { adapter: output } } : { Ddp: { address: (device as { address: string }).address, color: "Rgbw" as const } };
      expect(await send(engine, { SetOutput: { output, kind: to, universes: { first, count }, rate: usb ? "44" : "60" } }), `the desk takes output ${output}`).toBe("Accepted");
    }
    // After the outputs: the desk takes a panel over the end of a universe only when 1 output sends both.
    if (rig.file === undefined) await patchWalk(engine, rig);
    for (const [palette, colour] of Object.entries(PALETTES)) expect(await send(engine, { SetColourPalette: { name: palette, ...colour } })).toBe("Accepted");
    await page.goto(`/?engine=ws://${engine}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");

    const programmer = programmerOf(page);
    const buttons = (row: "Groups" | "Fixtures", name: string) => programmer.getByRole("group", { name: row, exact: true }).getByRole("button", { name, exact: true });
    const framesOf = (at: number) => frames().filter(({ device }) => device === devices[at]);
    await use({
      rig,
      page,
      engine,
      programmer,
      buttons,
      advance: (ms) => clock.advance(ms),
      /** The message shows the channels that are not as the charts say, and the walk goes on, so 1 run shows the faults of each state. */
      expectHeld: async (held, why = `the state ${held}`, own, states) => {
        await clock.advance(NEXT_FRAMES_MS);
        for (const [at, bytes] of expected(rig, held, own, states).entries()) {
          const { first } = rig.outputs[at];
          const got = framesOf(at).at(-1)?.channels;
          expect(got?.length, `the frame of output ${at + 1}`).toBe(bytes.length);
          expect.soft(litOf(first, got!), `output ${at + 1}: ${why}`).toEqual(litOf(first, bytes));
        }
      },
      inOneFrame: async (act, why, most = 1) => {
        await clock.advance(NEXT_FRAMES_MS);
        const before = devices.map((_, at) => framesOf(at).length);
        await act();
        await clock.advance(NEXT_FRAMES_MS);
        for (const at of devices.keys()) {
          const seen = framesOf(at).slice(before[at] - 1);
          expect.soft(seen.filter(({ channels }, n) => n > 0 && !isDeepStrictEqual(channels, seen[n - 1].channels)).length, `output ${at + 1} changes in at most ${most} frames: ${why}`).toBeLessThanOrEqual(most);
        }
      },
      selectAll: async () => {
        await useLayout(page, "Programmer");
        const names = namesOf(rig);
        const group = Object.entries(rig.groups).find(([, members]) => members.length === names.length)?.[0];
        for (const name of group === undefined ? names : [group]) await selectFixture(buttons(group === undefined ? "Fixtures" : "Groups", name));
      },
      palette: async (name) => {
        await showAttribute(page, "Palettes");
        await programmer.getByRole("group", { name: "Colour palettes", exact: true }).getByRole("button", { name, exact: true }).click();
      },
    });
  },
});
