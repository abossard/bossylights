import { expect, test } from "../engine";
import type { Locator, Page } from "@playwright/test";
import { createSocket } from "node:dgram";
import { copyFileSync, readFileSync } from "node:fs";
import { send, sent } from "../api";
import { barControls, checkLayout, useLayout } from "../layout";

const OUTPUT = 12;
/** The Mover of the garage rig (Q58) at 1/1 to 1/23: its intensity sets its two dimmer channels, Spot at 1/6 and Wash at 1/14. Its colour macro at 1/21 stays at 5. */
const SPOT = 6;
const WASH = 14;
/** The UV wash at 1/27 to 1/30: its dimmer is at 1/27. */
const UV = 27;
/** The Ball at 1/31 to 1/79: its master dimmer is at 1/36. */
const BALL = 36;
/** Stage holds the Mover and the UV wash. Front holds the UV wash and the Ball. The UV wash is in the two groups. */
const STAGE = "Stage";
const FRONT = "Front";

/** The output with the Mover, the UV wash and the Ball at full intensity, after the masters: Mover on 1/6 and 1/14, UV wash on 1/27, Ball on 1/36. */
type Output = { mover: number; uv: number; ball: number };

/** The debug mode of the output (Q50): the dimmer channels of the Mover, the UV wash and the Ball, 1/21, and the number of channels of universe 1 that are not 0. */
async function levels(engine: string) {
  const { first, bytes } = await sent(engine, OUTPUT);
  return { first, full: bytes.length >= 512, spot: bytes[SPOT - 1], wash: bytes[WASH - 1], uv: bytes[UV - 1], ball: bytes[BALL - 1], at21: bytes[20], lit: bytes.filter((value) => value !== 0).length };
}

/** What `levels` gives for `output`: the colour macro of the Mover stays at 5, and each channel that is not 0 adds to `lit`. */
const levelsOf = ({ mover, uv, ball }: Output) => ({ first: 1, full: true, spot: mover, wash: mover, uv, ball, at21: 5, lit: 1 + [mover, mover, uv, ball].filter((value) => value !== 0).length });

/** Checks `output` at the DMX output and in the debug mode. The debug mode shows each channel that is not 0, with its value. `why` names the step in a failure. */
async function expectOutput(engine: string, debug: Locator, output: Output, why?: string) {
  await useLayout(debug.page(), "Outputs");
  await expect.poll(() => levels(engine), { message: why }).toEqual(levelsOf(output));
  for (const [address, value] of [[SPOT, output.mover], [WASH, output.mover], [UV, output.uv], [BALL, output.ball]]) {
    const cell = debug.locator(`[data-channel="1/${address}"]`);
    if (value === 0) await expect(cell).toHaveCount(0);
    else await expect(cell).toHaveAttribute("data-value", String(value));
  }
}

/** Turns on the debug mode of the DDP output to `to` in the output list. */
async function debugOf(page: Page, to: string) {
  await useLayout(page, "Outputs");
  const line = page.getByTestId("outputs").getByRole("listitem").filter({ hasText: `DDP to ${to}` });
  await line.getByRole("button", { name: "Debug" }).click();
  const debug = line.getByTestId(`debug-${OUTPUT}`);
  await expect(debug).toHaveCount(1);
  return debug;
}

/** Presses the toggle button `button` and checks that it is then `pressed`. */
async function toggle(button: Locator, pressed: boolean) {
  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", String(pressed));
}

/** Programmer: select `fixtures`, store them as the group `name`, then clear the selection. No value is set, so each press adds to the selection. */
async function storeGroup(page: Page, name: string, fixtures: string[]) {
  await useLayout(page, "Programmer");
  const programmer = page.getByRole("region", { name: "Programmer" });
  for (const fixture of fixtures) await toggle(programmer.getByRole("button", { name: fixture, exact: true }), true);
  await programmer.getByLabel("Group name", { exact: true }).fill(name);
  await programmer.getByRole("button", { name: "Store group", exact: true }).click();
  await expect(programmer.getByRole("group", { name: "Groups", exact: true }).getByRole("button", { name, exact: true })).toHaveCount(1);
  for (const fixture of fixtures) await toggle(programmer.getByRole("button", { name: fixture, exact: true }), false);
}

/** Programmer: select the fixture, then set its intensity to full. */
async function full(page: Page, fixture: string) {
  await useLayout(page, "Programmer");
  const programmer = page.getByRole("region", { name: "Programmer" });
  await programmer.getByRole("button", { name: fixture, exact: true }).click();
  const intensity = programmer.getByRole("slider", { name: "Intensity" });
  await intensity.focus();
  await intensity.press("End");
  await expect(intensity).toHaveAttribute("aria-valuenow", "100");
}

/** The fader `name`: "Grand Master" in the bar, or "Group master of Stage" in Masters for the group master of Stage (A 37). */
const faderOf = async (page: Page, name: string) => (name === "Grand Master" ? await barControls(page) : page.getByRole("region", { name: "Masters", exact: true })).getByRole("slider", { name, exact: true });

/** The name of the fader of the group master of `group` (A 37). */
const masterOf = (group: string) => `Group master of ${group}`;

/** Sets the fader `name` in Masters to `percent`: from 100% down in steps of 10%. */
async function faderTo(page: Page, name: string, percent: number) {
  await useLayout(page, "Show");
  const fader = await faderOf(page, name);
  await fader.focus();
  await fader.press("End");
  for (let at = 100; at > percent; at -= 10) await fader.press("PageDown");
  await expect(fader).toHaveAttribute("aria-valuenow", String(percent));
}

/** Masters: select `group` in the choice "Group" and press "Add group master". The new fader shows at 100% (A 37). */
async function addGroupMaster(page: Page, group: string) {
  await useLayout(page, "Show");
  const playback = page.getByRole("region", { name: "Masters", exact: true });
  const choice = playback.getByRole("radiogroup", { name: "Group", exact: true }).getByRole("radio", { name: group, exact: true });
  await choice.click();
  await expect(choice).toHaveAttribute("aria-checked", "true");
  await playback.getByRole("button", { name: "Add group master", exact: true }).click();
  await expect(await faderOf(page, masterOf(group))).toHaveAttribute("aria-valuenow", "100");
  // REGION-FIT: Masters has a region of 3 rows. Each group master fader shows in full in it: its value, its track and its name.
  await checkLayout(page, `Masters with the group master of ${group}`);
}

/**
 * Each row sets one fader in Masters and gives the output with the Mover, the UV wash and the Ball at full intensity.
 * A master at `percent` gives the level round(percent × 255 / 100): 50% is 128. The masters on one fixture multiply, with one rounding:
 * 255 × 128/255 = 128, 255 × (128/255)² = 64.25 gives 64, and 255 × (128/255)³ = 32.25 gives 32.
 */
const ONE_GROUP_MASTER: Array<{ fader: string; percent: number; output: Output; why: string }> = [
  { fader: masterOf(STAGE), percent: 50, output: { mover: 128, uv: 128, ball: 255 }, why: "Stage scales the Mover and the UV wash only. The Ball is not in Stage." },
  { fader: masterOf(STAGE), percent: 0, output: { mover: 0, uv: 0, ball: 255 }, why: "Stage at 0% makes its group dark. The Ball stays at full." },
  { fader: masterOf(STAGE), percent: 50, output: { mover: 128, uv: 128, ball: 255 }, why: "Stage at 50% again." },
];
const TWO_GROUP_MASTERS: Array<{ fader: string; percent: number; output: Output; why: string }> = [
  { fader: masterOf(STAGE), percent: 100, output: { mover: 255, uv: 255, ball: 255 }, why: "Stage and Front at 100% do not scale." },
  { fader: masterOf(FRONT), percent: 50, output: { mover: 255, uv: 128, ball: 128 }, why: "Front scales the UV wash and the Ball only. The Mover is not in Front." },
  { fader: masterOf(STAGE), percent: 50, output: { mover: 128, uv: 64, ball: 128 }, why: "The UV wash is in Stage and Front: the two group masters multiply on it." },
  { fader: "Grand Master", percent: 50, output: { mover: 64, uv: 32, ball: 64 }, why: "The Grand Master multiplies with each group master." },
];

// GROUP-MASTER (Q26, A 37): the operator stores two groups in the programmer: Stage with the Mover and the UV wash, and Front with the UV wash and the Ball.
// The programmer sets the Mover, the UV wash and the Ball to full: 255 at 1/6, 1/14, 1/27 and 1/36. The colour macro of the Mover stays at 5 at 1/21.
// In Masters the operator selects Stage in the choice "Group" and presses "Add group master": the fader "Group master of Stage" shows at 100%.
// The fader scales the intensity of the fixtures of Stage only. Then the operator adds the group master of Front. On the UV wash the two group masters
// multiply, and the Grand Master multiplies with each group master. The colour macro is not an intensity: it stays at 5.
// The operator presses Record: Cue stack 1 holds the full intensities and plays them, so the output does not change. The show file that holds Cue stack 1
// holds each change before it. A new engine opens a copy of that show file: Masters shows the two group masters at 50%, and the button of Cue stack 1
// gives the scaled output with no move of a group master.
test("add a group master for the groups Stage and Front in Masters: each fader scales the intensity of its group only, the two group masters multiply on the UV wash that is in both groups, and the Grand Master multiplies with them, also after the desk opens the show file again", { tag: ["@GROUP-MASTER", "@SHOW-FILE-DELTA", "@REGION-FIT"] }, async ({ page, engine: ENGINE, show, openShow }, testInfo) => {
  const udp = createSocket("udp4");
  await new Promise<void>((bound) => udp.bind(0, "127.0.0.1", bound));
  const to = `127.0.0.1:${udp.address().port}`;
  try {
    await page.goto(`/?engine=ws://${ENGINE}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");

    // The output of OUT-DDP, set before the item, in debug mode. The output is at rest.
    expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: to, color: "Rgbw" } }, universes: { first: 1, count: 1 }, rate: null } })).toBe("Accepted");
    const debug = await debugOf(page, to);
    await expectOutput(ENGINE, debug, { mover: 0, uv: 0, ball: 0 });

    // GROUP-MAKE: store the groups Stage and Front in the programmer.
    await storeGroup(page, STAGE, ["Mover", "UV wash"]);
    await storeGroup(page, FRONT, ["UV wash", "Ball"]);

    // The programmer sets the Mover, the UV wash and the Ball to full. The Grand Master is at 100%: 255 on each dimmer channel.
    await full(page, "Mover");
    await full(page, "UV wash");
    await full(page, "Ball");
    await expectOutput(ENGINE, debug, { mover: 255, uv: 255, ball: 255 });

    // Add the group master of Stage in Masters. At 100% it does not change the output.
    await addGroupMaster(page, STAGE);
    await expect(await faderOf(page, "Grand Master")).toHaveAttribute("aria-valuenow", "100");
    await expectOutput(ENGINE, debug, { mover: 255, uv: 255, ball: 255 });

    for (const { fader, percent, output, why } of ONE_GROUP_MASTER) {
      await faderTo(page, fader, percent);
      await expectOutput(ENGINE, debug, output, why);
    }

    // Add the group master of Front. At 100% it does not change the output. Stage stays at 50%.
    await addGroupMaster(page, FRONT);
    await expect(await faderOf(page, masterOf(STAGE))).toHaveAttribute("aria-valuenow", "50");
    await expectOutput(ENGINE, debug, { mover: 128, uv: 128, ball: 255 });

    for (const { fader, percent, output, why } of TWO_GROUP_MASTERS) {
      await faderTo(page, fader, percent);
      await expectOutput(ENGINE, debug, output, why);
    }

    // Record: Cue stack 1 holds the full intensities and plays them. The output does not change.
    await useLayout(page, "Programmer");
    await page.getByRole("region", { name: "Programmer" }).getByRole("button", { name: "Record", exact: true }).click();
    await useLayout(page, "Show");
    const cueStack = page.getByRole("region", { name: "Execute", exact: true }).getByRole("button", { name: /^Cue stack 1\b/ });
    await expect(cueStack).toHaveAttribute("aria-pressed", "true");
    await expectOutput(ENGINE, debug, { mover: 64, uv: 32, ball: 64 });

    // The engine saves in the background, and the show file that holds Cue stack 1 holds each change before it. The desk opens a copy of that show file in a new engine. The output is at rest.
    await expect.poll(() => readFileSync(show, "utf8").includes('"Cue stack 1"')).toBe(true);
    const copy = testInfo.outputPath("reopened.bossylights");
    copyFileSync(show, copy);
    const AGAIN = await openShow(copy);
    await page.goto(`/?engine=ws://${AGAIN}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");
    const debugAgain = await debugOf(page, to);
    await expectOutput(AGAIN, debugAgain, { mover: 0, uv: 0, ball: 0 });

    // The show file keeps each group master and its level: Masters shows Stage and Front at 50%. The Grand Master is at 100%.
    await faderTo(page, "Grand Master", 100);
    await expect(await faderOf(page, masterOf(STAGE))).toHaveAttribute("aria-valuenow", "50");
    await expect(await faderOf(page, masterOf(FRONT))).toHaveAttribute("aria-valuenow", "50");

    // The button of Cue stack 1 plays the full intensities. The two group masters scale them with no move: 128 for the Mover, 64 for the UV wash, 128 for the Ball.
    await useLayout(page, "Show");
    await toggle(page.getByRole("region", { name: "Execute", exact: true }).getByRole("button", { name: /^Cue stack 1\b/ }), true);
    await expectOutput(AGAIN, debugAgain, { mover: 128, uv: 64, ball: 128 });

    // The Grand Master at 50% multiplies with them again.
    await faderTo(page, "Grand Master", 50);
    await expectOutput(AGAIN, debugAgain, { mover: 64, uv: 32, ball: 64 });
  } finally {
    udp.close();
  }
});
