// The delta check of a workflow test that reads the DMX output (FRAME-DELTA, DECISIONS.md "The delta rule").
// A test compares only the channels that an action changes, before and after the action. It does not compare each lit channel of the frame.
import { expect, type Locator, type Page } from "@playwright/test";
import { sent } from "./api";
import { inLayout } from "./layout";
import { afterEngine, settled } from "./settled";

/** Each channel that is not 0, with its value, for example { "1/21": 5 }. */
export type Lit = Record<string, number>;

/** The channels of `bytes` that are not 0: the values of an output from address 1 of universe `first` on. */
export const litOf = (first: number, bytes: number[]): Lit =>
  Object.fromEntries(bytes.flatMap((value, at): [string, number][] => (value > 0 ? [[`${first + Math.floor(at / 512)}/${(at % 512) + 1}`, value]] : [])));

/** The channels whose value differs between the frame `before` and the frame `after`, each with its value in `after`. A channel that goes dark has the value 0. */
export function changes(before: Lit, after: Lit): Lit {
  const channels = new Set([...Object.keys(before), ...Object.keys(after)]);
  return Object.fromEntries([...channels].flatMap((channel): [string, number][] => ((before[channel] ?? 0) === (after[channel] ?? 0) ? [] : [[channel, after[channel] ?? 0]])));
}

/**
 * Checks the debug mode of an output in the UI: each channel of `changed` shows its value. The debug mode shows no entry for a channel with the value 0.
 * The UI reads the output after the engine frame, so the check waits for the event "the page shows the picture of the last frame" (`settled`), then reads the debug cells one time.
 */
export async function expectShown(debug: Locator, changed: Lit) {
  await inLayout(debug.page(), "Outputs", async () => {
    await settled(debug.page());
    const shown = await debug.locator("[data-channel]").evaluateAll((spans, channels) => {
      const cells = new Map(spans.map((span) => [span.getAttribute("data-channel"), Number(span.getAttribute("data-value"))]));
      return Object.fromEntries(channels.map((channel) => [channel, cells.get(channel) ?? 0]));
    }, Object.keys(changed));
    expect(shown).toEqual(changed);
  });
}

/**
 * The debug mode of `output` (Q50): its first universe, whether it sends each channel of `universes`, and each channel that is not 0. With no `universes`, it sends 1 or more.
 * A set of universes can have a gap: each channel has the universe that the engine names.
 */
export async function litAt(engine: string, output: number, universes?: number[]) {
  const { universes: parts, bytes } = await sent(engine, output);
  const from = parts.map((_, n) => parts.slice(0, n).reduce((sum, [, channels]) => sum + channels, 0));
  const lit: Lit = Object.assign({}, ...parts.map(([universe, channels], n) => litOf(universe, bytes.slice(from[n], from[n] + channels))));
  return { first: parts[0][0], full: universes ? bytes.length === universes.length * 512 : bytes.length >= 512, lit };
}

/** Turns on the debug mode of the DDP output `output` to `to` in the output list. Then the desk shows its layout of before. */
export async function debugOf(page: Page, to: string, output: number) {
  const line = page.getByTestId("outputs").getByRole("listitem").filter({ hasText: `DDP to ${to}` });
  const debug = line.getByTestId(`debug-${output}`);
  await inLayout(page, "Outputs", async () => {
    await line.getByRole("button", { name: "Debug" }).click();
    await expect(debug).toHaveCount(1);
  });
  return debug;
}

/** Checks the debug mode in the UI: each channel of `lit` with its value, and no other channel that is not 0. */
export async function expectLit(debug: Locator, lit: Lit) {
  await inLayout(debug.page(), "Outputs", async () => {
    await expect(debug.locator("[data-channel]")).toHaveCount(Object.keys(lit).length);
    for (const [channel, value] of Object.entries(lit)) await expect(debug.locator(`[data-channel="${channel}"]`)).toHaveAttribute("data-value", String(value));
  });
}

/** Checks the output `output` of `engine` and its debug mode in the UI: `lit`, and no other channel that is not 0. */
export async function expectSent(engine: string, output: number, debug: Locator, lit: Lit, universes?: number[]) {
  await afterEngine(() => litAt(engine, output, universes)).toEqual({ first: universes?.[0] ?? 1, full: true, lit });
  await expectLit(debug, lit);
}
