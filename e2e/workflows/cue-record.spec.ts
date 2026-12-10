import { expect, test } from "../engine";
import type { Locator, Page } from "@playwright/test";
import { createSocket, type Socket } from "node:dgram";
import { send, sent } from "../api";

const OUTPUT = 12;
/** The Mover of the garage rig (Q58) at 1/1 to 1/23: its intensity sets its two dimmer channels, Spot at 1/6 and Wash at 1/14. Its colour macro at 1/21 stays at 5. */
const SPOT = 6;
const WASH = 14;
/** The UV wash of the garage rig at 1/27 to 1/30: its dimmer is at 1/27. */
const UV = 27;
const GROUP = "Stage";

type Look = { spot: number; wash: number; uv: number; at21: number; lit: number };

/** The dimmer channels of the Mover and the UV wash, 1/21, and the number of channels that are not 0, in the channels of universe 1 from address 1. */
const lookOf = (channels: number[]): Look => ({ spot: channels[SPOT - 1], wash: channels[WASH - 1], uv: channels[UV - 1], at21: channels[20], lit: channels.filter((value) => value > 0).length });

/** The output at rest: only the colour macro of the Mover, 5 at 1/21. */
const REST: Look = { spot: 0, wash: 0, uv: 0, at21: 5, lit: 1 };
/** The group Stage at full intensity: 255 at 1/6, 1/14 and 1/27. */
const FULL: Look = { spot: 255, wash: 255, uv: 255, at21: 5, lit: 4 };
/** The group Stage at 50% intensity: 128 at 1/6, 1/14 and 1/27. */
const HALF: Look = { spot: 128, wash: 128, uv: 128, at21: 5, lit: 4 };

/** The debug mode of the output (Q50): the look of universe 1. */
async function levels(engine: string) {
  const { first, bytes } = await sent(engine, OUTPUT);
  return { first, full: bytes.length >= 512, ...lookOf(bytes) };
}

/**
 * Each frame that the DDP output sends to `udp`, in the order of arrival: the channels from offset 0.
 * A frame can come in more than one packet. Push, bit 0 of byte 0 of the DDP header, marks the last packet of a frame (e2e/ddp.ts).
 */
function framesOf(udp: Socket) {
  const frames: number[][] = [];
  const shown: number[] = [];
  udp.on("message", (packet) => {
    if (packet.length < 10) return;
    const offset = packet.readUInt32BE(4);
    packet.subarray(10, 10 + packet.readUInt16BE(8)).forEach((value, at) => (shown[offset + at] = value));
    if ((packet[0] & 0x01) !== 0) frames.push([...shown]);
  });
  return frames;
}

/** Moves the Intensity fader to `percent`: from 100% down in steps of 10%. */
async function intensityTo(page: Page, percent: number) {
  const intensity = page.getByRole("region", { name: "Programmer" }).getByRole("slider", { name: "Intensity" });
  await intensity.focus();
  await intensity.press("End");
  for (let at = 100; at > percent; at -= 10) await intensity.press("PageDown");
  await expect(intensity).toHaveAttribute("aria-valuenow", String(percent));
}

/** Presses the toggle button `button` and checks that it is then `pressed`. */
async function toggle(button: Locator, pressed: boolean) {
  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", String(pressed));
}

/** Turns on the debug mode of the DDP output to `to` in the output list. */
async function debugOf(page: Page, to: string) {
  const line = page.getByTestId("outputs").getByRole("listitem").filter({ hasText: `DDP to ${to}` });
  await line.getByRole("button", { name: "Debug" }).click();
  const debug = line.getByTestId(`debug-${OUTPUT}`);
  await expect(debug).toHaveCount(1);
  return debug;
}

/** Checks the debug mode in the UI: `value` at 1/6, 1/14 and 1/27, 5 at 1/21, and no other channel that is not 0. */
async function expectDebug(debug: Locator, value: number) {
  await expect(debug.locator("[data-channel]")).toHaveCount(value === 0 ? 1 : 4);
  for (const channel of [SPOT, WASH, UV]) await expect(debug.locator(`[data-channel="1/${channel}"]`)).toHaveCount(value === 0 ? 0 : 1);
  if (value !== 0) for (const channel of [SPOT, WASH, UV]) await expect(debug.locator(`[data-channel="1/${channel}"]`)).toHaveAttribute("data-value", String(value));
  await expect(debug.locator('[data-channel="1/21"]')).toHaveAttribute("data-value", "5");
}

/** The button of the cue stack `name` in Execute. Its name starts with the name of the cue stack. */
function buttonOf(page: Page, name: string) {
  return page.getByRole("region", { name: "Execute", exact: true }).getByRole("button", { name: new RegExp(`^${name}\\b`) });
}

// CUE-RECORD-FIRST (Q14, Q15, Q16, M5, M12): the operator builds a cue in the programmer (Q14). The group button Stage selects the Mover and the UV wash (Q15),
// and the Intensity fader at full gives 255 at 1/6, 1/14 and 1/27. The operator presses Record in the programmer: the desk stores the values as a cue
// in a new cue stack, and the new cue stack starts. The programmer releases its values (M12). The cue stack now gives the values, so the DMX output
// does not change: the test checks each frame that the output sends, from the press on Record on.
// The programmer holds no value after Record: the Intensity fader of Stage shows 0, the value that the programmer holds (A 9).
// A Release in the programmer leaves the values of the cue at the output. The programmer has priority over all cue stacks: Stage at 50% gives 128,
// and a Release gives the 255 of the cue again, because the cue stack below gets control again.
// The decision for a missing decision, which the build agent adds to DECISIONS.md:
// (A 17) After Record the programmer also clears the selection, as CLEAR in MagicQ deselects the heads. Each fixture button and group button is then not pressed.
// CUE-PLAY-BUTTON (Q14, M12, A 18): each new cue stack gets a button with its name in Execute, "Cue stack 1", then "Cue stack 2". The button is pressed
// while its cue stack runs. A press stops the cue stack, and its channels go back to the value below: here the home value, 0 at 1/6, 1/14 and 1/27.
// A second press starts the cue stack again, and the output sends the values of the cue. The test stops Cue stack 1 before it records Cue stack 2,
// so that only one cue stack runs at a time: the priority of two cue stacks is in CUE-FADE.
test("press the group button Stage, set the intensity to full and press Record: the new cue stack starts, the programmer releases the values, the output does not change, and a Release in the programmer leaves the values of the cue at the output. The button of each new cue stack in Execute stops and starts it", { tag: ["@CUE-RECORD-FIRST", "@CUE-PLAY-BUTTON"] }, async ({ page, engine: ENGINE }) => {
  const udp = createSocket("udp4");
  const frames = framesOf(udp);
  await new Promise<void>((bound) => udp.bind(0, "127.0.0.1", bound));
  const to = `127.0.0.1:${udp.address().port}`;
  try {
    await page.goto(`/?engine=ws://${ENGINE}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");

    // The output of OUT-DDP, set before the item, in debug mode. The output is at rest.
    expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: to, color: "Rgbw" } }, universes: { first: 1, count: 1 }, rate: null } })).toBe("Accepted");
    const debug = await debugOf(page, to);
    await expect.poll(() => levels(ENGINE)).toEqual({ first: 1, full: true, ...REST });

    // The group Stage of GROUP-MAKE: select the Mover and the UV wash, type the name Stage and store the group. Then clear the selection.
    const programmer = page.getByRole("region", { name: "Programmer" });
    const mover = programmer.getByRole("button", { name: "Mover", exact: true });
    const uv = programmer.getByRole("button", { name: "UV wash", exact: true });
    await toggle(mover, true);
    await toggle(uv, true);
    await programmer.getByLabel("Group name", { exact: true }).fill(GROUP);
    await programmer.getByRole("button", { name: "Store group", exact: true }).click();
    const group = programmer.getByRole("group", { name: "Groups", exact: true }).getByRole("button", { name: GROUP, exact: true });
    await expect(group).toHaveCount(1);
    await toggle(mover, false);
    await toggle(uv, false);
    await expect(group).toHaveAttribute("aria-pressed", "false");

    // Press the group button Stage and set the intensity to full: 255 at 1/6, 1/14 and 1/27. Each frame at the output gives the same values.
    await toggle(group, true);
    await intensityTo(page, 100);
    await expect.poll(() => levels(ENGINE)).toEqual({ first: 1, full: true, ...FULL });
    await expect.poll(() => frames.length > 0 && lookOf(frames[frames.length - 1])).toEqual(FULL);
    await expectDebug(debug, 255);

    // Press Record. The programmer clears the selection (A 17).
    const atRecord = frames.length;
    await programmer.getByRole("button", { name: "Record", exact: true }).click();
    await expect(group).toHaveAttribute("aria-pressed", "false");
    await expect(mover).toHaveAttribute("aria-pressed", "false");
    await expect(uv).toHaveAttribute("aria-pressed", "false");

    // The programmer released the values: press Stage, and the Intensity fader shows 0, the intensity that the programmer holds.
    await toggle(group, true);
    const intensity = programmer.getByRole("slider", { name: "Intensity" });
    await expect(intensity).toHaveAttribute("aria-valuenow", "0");

    // The new cue stack plays the cue: the output does not change. Each frame from the press on Record gives 255 at 1/6, 1/14 and 1/27.
    const released = frames.length;
    await expect.poll(() => frames.length).toBeGreaterThan(released + 2);
    expect(frames.slice(atRecord).map(lookOf).filter((look) => JSON.stringify(look) !== JSON.stringify(FULL))).toEqual([]);
    await expect.poll(() => levels(ENGINE)).toEqual({ first: 1, full: true, ...FULL });
    await expectDebug(debug, 255);

    // A Release in the programmer leaves the values of the cue at the output. The desk does not refuse it.
    await programmer.getByRole("button", { name: "Release", exact: true }).click();
    await expect(programmer.getByRole("alert")).toHaveCount(0);
    await expect.poll(() => levels(ENGINE)).toEqual({ first: 1, full: true, ...FULL });
    await expectDebug(debug, 255);

    // The programmer has priority over the cue stack: Stage at 50% gives 128 at 1/6, 1/14 and 1/27.
    await intensityTo(page, 50);
    await expect.poll(() => levels(ENGINE)).toEqual({ first: 1, full: true, ...HALF });
    await expectDebug(debug, 128);

    // Release: the cue stack below gets control again, and the output gives the 255 of the cue. The Intensity fader shows 0.
    await programmer.getByRole("button", { name: "Release", exact: true }).click();
    await expect.poll(() => levels(ENGINE)).toEqual({ first: 1, full: true, ...FULL });
    await expectDebug(debug, 255);
    await expect(intensity).toHaveAttribute("aria-valuenow", "0");

    // No frame from the press on Record went below the values of the programmer or the cue: 128 to 255 at 1/6, 1/14 and 1/27, 5 at 1/21, and no other channel.
    const last = frames.length;
    await expect.poll(() => frames.length).toBeGreaterThan(last + 2);
    expect(frames.slice(atRecord).map(lookOf).filter((look) => look.lit !== 4 || look.at21 !== 5 || Math.min(look.spot, look.wash, look.uv) < 128)).toEqual([]);
    expect(lookOf(frames[frames.length - 1])).toEqual(FULL);

    // Execute has one button for the new cue stack, with its name "Cue stack 1" (A 18). It is pressed, because the cue stack runs.
    const execute = page.getByRole("region", { name: "Execute", exact: true });
    const first = buttonOf(page, "Cue stack 1");
    await expect(first).toHaveCount(1);
    await expect(first).toContainText("Cue stack 1");
    await expect(execute.getByRole("button", { name: /^Cue stack/ })).toHaveCount(1);
    await expect(first).toHaveAttribute("aria-pressed", "true");

    // Press the button: the cue stack stops, and its channels go back to the home value. The output is at rest again: 0 at 1/6, 1/14 and 1/27, 5 at 1/21.
    await toggle(first, false);
    await expect.poll(() => levels(ENGINE)).toEqual({ first: 1, full: true, ...REST });
    await expectDebug(debug, 0);
    await expect.poll(() => frames.length > 0 && lookOf(frames[frames.length - 1])).toEqual(REST);

    // Press it again: the cue stack starts, and the output sends the values of the cue, 255 at 1/6, 1/14 and 1/27.
    await toggle(first, true);
    await expect.poll(() => levels(ENGINE)).toEqual({ first: 1, full: true, ...FULL });
    await expectDebug(debug, 255);

    // Stop Cue stack 1 again. Then program a second cue: Stage at 50% gives 128 at 1/6, 1/14 and 1/27.
    await toggle(first, false);
    await expect.poll(() => levels(ENGINE)).toEqual({ first: 1, full: true, ...REST });
    if ((await group.getAttribute("aria-pressed")) !== "true") await toggle(group, true);
    await intensityTo(page, 50);
    await expect.poll(() => levels(ENGINE)).toEqual({ first: 1, full: true, ...HALF });

    // Press Record: the desk stores the cue in the new cue stack "Cue stack 2", and Execute gets its button. The new cue stack runs, so its button is pressed.
    // Cue stack 1 stays stopped. The output does not change: 128 at 1/6, 1/14 and 1/27.
    await programmer.getByRole("button", { name: "Record", exact: true }).click();
    const second = buttonOf(page, "Cue stack 2");
    await expect(second).toHaveCount(1);
    await expect(second).toContainText("Cue stack 2");
    await expect(execute.getByRole("button", { name: /^Cue stack/ })).toHaveCount(2);
    await expect(second).toHaveAttribute("aria-pressed", "true");
    await expect(first).toHaveAttribute("aria-pressed", "false");
    await expect(intensity).toHaveAttribute("aria-valuenow", "0");
    await expect.poll(() => levels(ENGINE)).toEqual({ first: 1, full: true, ...HALF });
    await expectDebug(debug, 128);

    // Press the button of Cue stack 2: it stops, and the output is at rest.
    await toggle(second, false);
    await expect.poll(() => levels(ENGINE)).toEqual({ first: 1, full: true, ...REST });
    await expectDebug(debug, 0);

    // Each button plays its own cue: Cue stack 1 gives 255, and a second press stops it.
    await toggle(first, true);
    await expect.poll(() => levels(ENGINE)).toEqual({ first: 1, full: true, ...FULL });
    await expectDebug(debug, 255);
    await expect(second).toHaveAttribute("aria-pressed", "false");
    await toggle(first, false);
    await expect.poll(() => levels(ENGINE)).toEqual({ first: 1, full: true, ...REST });
    await expectDebug(debug, 0);

    // Cue stack 2 gives 128 again, and a second press stops it.
    await toggle(second, true);
    await expect.poll(() => levels(ENGINE)).toEqual({ first: 1, full: true, ...HALF });
    await expectDebug(debug, 128);
    await toggle(second, false);
    await expect.poll(() => levels(ENGINE)).toEqual({ first: 1, full: true, ...REST });
    await expectDebug(debug, 0);
    await expect.poll(() => frames.length > 0 && lookOf(frames[frames.length - 1])).toEqual(REST);
  } finally {
    udp.close();
  }
});
