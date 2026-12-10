import { expect, test } from "../engine";
import type { Locator, Page } from "@playwright/test";
import { createSocket } from "node:dgram";
import { send, sent } from "../api";

const OUTPUT = 12;
/** The Mover of the garage rig (Q58) at 1/1 to 1/23: its intensity sets its two dimmer channels, Spot at 1/6 and Wash at 1/14. Its colour macro at 1/21 stays at 5. */
const SPOT = 6;
const WASH = 14;
/** The UV wash of the garage rig at 1/27 to 1/30: its dimmer is at 1/27. */
const UV = 27;
const GROUP = "Stage";

/** The debug mode of the output (Q50): the dimmer channels of the Mover and the UV wash, 1/21, and the number of channels of universe 1 that are not 0. */
async function levels(engine: string) {
  const { first, bytes } = await sent(engine, OUTPUT);
  return { first, full: bytes.length >= 512, spot: bytes[SPOT - 1], wash: bytes[WASH - 1], uv: bytes[UV - 1], at21: bytes[20], lit: bytes.filter((value) => value !== 0).length };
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

// GROUP-MAKE (Q12, Q15): in the programmer the operator selects the Mover and the UV wash, types the name "Stage" and stores the two fixtures as a group.
// As in MagicQ, a press on a fixture button adds the fixture to the selection, and a second press removes it.
// After a value is set, the next press on a fixture starts a new selection, so the older tests that select one fixture after another stay true.
// The operator clears the selection: the output stays dark, with only the colour macro of the Mover at 5 on 1/21.
// Then the operator presses the group button "Stage" and sets the intensity to full: 255 at 1/6 and 1/14 (the Mover) and at 1/27 (the UV wash).
// At 50% intensity each fixture of the group gets 128. The Ball and the Strobe are not in the group: they stay at 0.
test("select the Mover and the UV wash and store them as the group Stage: press the group button, set the intensity, and the output sends the value at each fixture of the group", { tag: ["@GROUP-MAKE"] }, async ({ page, engine: ENGINE }) => {
  const udp = createSocket("udp4");
  await new Promise<void>((bound) => udp.bind(0, "127.0.0.1", bound));
  const to = `127.0.0.1:${udp.address().port}`;
  try {
    await page.goto(`/?engine=ws://${ENGINE}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");

    // The output of OUT-DDP, set before the item, in debug mode.
    expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: to, color: "Rgbw" } }, universes: { first: 1, count: 1 }, rate: null } })).toBe("Accepted");
    const line = page.getByTestId("outputs").getByRole("listitem").filter({ hasText: `DDP to ${to}` });
    await line.getByRole("button", { name: "Debug" }).click();
    const debug = line.getByTestId(`debug-${OUTPUT}`);
    await expect(debug).toHaveCount(1);
    await expect.poll(() => levels(ENGINE)).toEqual({ first: 1, full: true, spot: 0, wash: 0, uv: 0, at21: 5, lit: 1 });

    // Programmer: select the Mover and the UV wash. Both stay selected.
    const programmer = page.getByRole("region", { name: "Programmer" });
    const mover = programmer.getByRole("button", { name: "Mover", exact: true });
    const uv = programmer.getByRole("button", { name: "UV wash", exact: true });
    await toggle(mover, true);
    await toggle(uv, true);
    await expect(mover).toHaveAttribute("aria-pressed", "true");

    // Store the two fixtures as a group with the name "Stage". The programmer shows a group button with that name.
    await programmer.getByLabel("Group name", { exact: true }).fill(GROUP);
    await programmer.getByRole("button", { name: "Store group", exact: true }).click();
    const group = programmer.getByRole("button", { name: GROUP, exact: true });
    await expect(group).toHaveCount(1);

    // Clear the selection. No intensity is set: the output stays dark.
    await toggle(mover, false);
    await toggle(uv, false);
    await expect(group).toHaveAttribute("aria-pressed", "false");
    await expect.poll(() => levels(ENGINE)).toEqual({ first: 1, full: true, spot: 0, wash: 0, uv: 0, at21: 5, lit: 1 });

    // Press the group button and set the intensity to full: 255 at each fixture of the group, at 1/6, 1/14 and 1/27.
    await toggle(group, true);
    await intensityTo(page, 100);
    await expect.poll(() => levels(ENGINE)).toEqual({ first: 1, full: true, spot: 255, wash: 255, uv: 255, at21: 5, lit: 4 });
    await expect(debug.locator("[data-channel]")).toHaveCount(4);
    await expect(debug.locator(`[data-channel="1/${SPOT}"]`)).toHaveAttribute("data-value", "255");
    await expect(debug.locator(`[data-channel="1/${WASH}"]`)).toHaveAttribute("data-value", "255");
    await expect(debug.locator(`[data-channel="1/${UV}"]`)).toHaveAttribute("data-value", "255");

    // The intensity at 50%: 128 at each fixture of the group. The fixtures outside the group stay at 0.
    await intensityTo(page, 50);
    await expect.poll(() => levels(ENGINE)).toEqual({ first: 1, full: true, spot: 128, wash: 128, uv: 128, at21: 5, lit: 4 });
    await expect(debug.locator(`[data-channel="1/${SPOT}"]`)).toHaveAttribute("data-value", "128");
    await expect(debug.locator(`[data-channel="1/${WASH}"]`)).toHaveAttribute("data-value", "128");
    await expect(debug.locator(`[data-channel="1/${UV}"]`)).toHaveAttribute("data-value", "128");
  } finally {
    udp.close();
  }
});
