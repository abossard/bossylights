// The delta check of a workflow test that reads the DMX output (FRAME-DELTA, DECISIONS.md "The delta rule").
// A test compares only the channels that an action changes, before and after the action. It does not compare each lit channel of the frame.
import { expect, type Locator } from "@playwright/test";

/** Each channel that is not 0, with its value, for example { "1/21": 5 }. */
export type Lit = Record<string, number>;

/** The channels whose value differs between the frame `before` and the frame `after`, each with its value in `after`. A channel that goes dark has the value 0. */
export function changes(before: Lit, after: Lit): Lit {
  const channels = new Set([...Object.keys(before), ...Object.keys(after)]);
  return Object.fromEntries([...channels].flatMap((channel): [string, number][] => ((before[channel] ?? 0) === (after[channel] ?? 0) ? [] : [[channel, after[channel] ?? 0]])));
}

/**
 * Checks the debug mode of an output in the UI: each channel of `changed` shows its value. The debug mode shows no entry for a channel with the value 0.
 * The UI reads the output after the engine frame, so the check waits until the UI shows the values.
 */
export async function expectShown(debug: Locator, changed: Lit) {
  await expect
    .poll(() =>
      debug.locator("[data-channel]").evaluateAll((spans, channels) => {
        const shown = new Map(spans.map((span) => [span.getAttribute("data-channel"), Number(span.getAttribute("data-value"))]));
        return Object.fromEntries(channels.map((channel) => [channel, shown.get(channel) ?? 0]));
      }, Object.keys(changed)),
    )
    .toEqual(changed);
}
