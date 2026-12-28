import { execFileSync } from "node:child_process";
import { cpSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Command } from "../../ui/src/engine-api.ts";
import { query, request, send } from "../api";
import { latePictures } from "../commands";
import { faderTo, record, stack, toggle } from "../cue-stacks";
import { ALL, AT_REST, cue, DMX_LIGHTS, light, LIGHTS, lit, openDesk, placesOf, RED_LINE, type Span, stackOf, STRIPS, test as base, USB_GONE, USB_SERIAL, UV_WASH, WASH_ONLY } from "../devices";
import { editRoom, placeXOf, typeX } from "../draws-3d";
import { expect } from "../engine";
import { FAULTS, garage, pressesWith, pressWash, swapped } from "../faults";
import type { Frame } from "../frames";
import { averagesOf, barControls, barOf, checkLayout, pressUndo, programmerOf, selectFixture, showFader, showLayout, useLayout } from "../layout";
import { CHANNELS, doctorButton, doctorIn, keepThis, personAt, press, pressBlackout, type Rig, stripIn } from "../person";
import { afterEmitted, afterFile, afterFrames, afterRequests, settled } from "../settled";
import { plugWidget } from "../widget";
import { expectMasters, expectSources, HOME_BELOW, pressChannel, REASON, type Source, starting } from "../why";

// DOCTOR (plan/open/03-0515-DOCTOR): Doctor checks the real rig with the operator. The desk decides what it can see, and asks 1 clear question for what only a person can see.
// A robot does each check in the real UI (`person.ts`). It does the text beside Do, and answers from the frames of the fake devices. `faults.ts` has a fault for each line `breaks` of a check.
// The garage rig has 2 outputs (`devices.ts`). In most tests Cue stack 1 holds the UV wash at full, 255 at 1/27, and the programmer holds LED Matrix line 2 in red.

const SPAN_MS = 2000;
/** The time between two tries of the page to connect again (`ui/src/engine.ts`). */
const RETRY_MS = 1000;
/** The channel of the UV wash that gives its light. */
const WASH = 27;
const NAMES = { tonight: "The show of tonight", blackout: "Blackout on each light", "adapter-cable": "Cable of the DMX adapter", "press-to-output": "From the press to the outputs", evening: "The full evening", "rig-lights": "Each light is the light in Patch", "strips-order": "Order and light of the strips" };
const TAGS = ["@DOCTOR", "@DOCTOR-DESK"];
const ALONE = ["@DOCTOR", "@DOCTOR-ALONE"];
const LIGHT = ["@DOCTOR", "@DOCTOR-LIGHT"];
/** The commit that the engine names as its build in the test of the show. */
const BUILD = "5a17a37";
/** What both outputs send when no cue stack plays and the programmer is empty. */
const DARK = { usb: [AT_REST], strips: [[]] };
/** PERFORM needs an open song. */
const ONE_SONG = { songs: [{ path: "Friday.mp3", hash: "ab".repeat(32), title: "Friday", length: 180_000 }] };
/** The number of the UV wash in Patch, from 1. */
const WASH_FIXTURE = 3;

/** PERFORM goes on with the song of the show, or it goes off. */
async function perform(engine: string, on: boolean) {
  if (on) expect(await request(engine, { OpenSong: { song: 0, show_id: (await query(engine)).show_id } })).toBe("Accepted");
  expect(await request(engine, { PerformSong: { on } })).toBe("Accepted");
}
/** The lines that `scripts/doctor.mjs` prints for the next agent from the results in `folder`. */
const told = (folder: string, ...more: string[]) => execFileSync("node", ["scripts/doctor.mjs", ...more, folder], { encoding: "utf8" }).trimEnd().split("\n");

/** The engine of the test has Doctor, with a folder for the results and the limits of the operator. The folder is not there yet. `rig` is what the person needs. */
const test = base.extend<{ rig: Rig }>({
  doctor: async ({}, use, testInfo) => use(testInfo.outputPath("doctor")),
  rig: async ({ page, engine, clock, adapters, devices, frames }, use) => use({ page, engine, clock, adapters, devices, frames }),
});

/** Each different value of `read` in a row of frames, in order, with no value two times after each other. */
const changesIn = <T>(frames: Frame[], read: (channels: number[]) => T) => frames.map(({ channels }) => read(channels)).filter((value, at, all) => at === 0 || value !== all[at - 1]);
const washIn = (frames: Frame[]) => changesIn(frames, (channels) => channels[WASH - 1]);
const lightIn = (frames: Frame[]) => changesIn(frames, (channels) => channels.some((value) => value > 0));

test("The checks have a robot: each line breaks of a check in doctor/ is a fault of the test, with the same rules", { tag: TAGS }, () => {
  const lines = readdirSync("doctor")
    .filter((file) => file.endsWith(".check"))
    .flatMap((file) =>
      [...readFileSync(join("doctor", file), "utf8").matchAll(/^breaks (\S+) finds (.+)$/gm)].map(([, fault, rules]) => ({ check: file.replace(/\.check$/, ""), fault, rules: rules.split(", ").sort() })),
    );
  const rows = Object.entries(FAULTS).map(([fault, { check, finds }]) => ({ check, fault, rules: Object.keys(finds).sort() }));
  const byName = (a: { fault: string }, b: { fault: string }) => a.fault.localeCompare(b.fault);
  expect(lines.sort(byName)).toEqual(rows.sort(byName));
});

test.describe(() => {
  test.use({ extra: { looks: [...WASH_ONLY, ...ALL], execute: placesOf(1, 2) } });
  test("A good rig gives Ready: the operator does Blackout and the cable of the adapter as Doctor says, each light goes to 0 and back, 2 windows show the same step, and a new engine has the results", { tag: TAGS }, async ({ rig, own, doctor: folder, context, spanOf }, testInfo) => {
    const { page, engine, clock, devices, frames } = rig;
    const of = (name: string) => frames().filter(({ device }) => device === name);
    await openDesk(rig);
    const dark = await spanOf(() => clock.advance(SPAN_MS));
    expect({ usb: dark.usb.values, strips: dark.strips.values }, "the rig is dark").toEqual({ usb: [AT_REST], strips: [[]] });

    // The show of tonight: the desk asks only for the optional controller that is not there. Then Blackout is open.
    const person = personAt(rig);
    const { view, does, expectResult } = person.doctor;
    await person.doctor.open();
    for (const name of ["Programmer", "Patch", "Outputs", "Stage", "Song", "Engine", "Show"]) {
      await barOf(page).getByRole("button", { name, exact: true }).click();
      await expect(doctorButton(page)).toBeInViewport({ ratio: 1 });
      await checkLayout(page, `Doctor in ${name}, the show of tonight`);
    }
    await expect(person.doctor.question).toHaveAccessibleName("Do you need APC mini mk2 tonight?");
    await person.answer();
    await expect(doctorButton(page)).toContainText("Open: Blackout");

    // Blackout. No light is on, so Doctor names the cue stack with the most lights.
    await press(view, /^Start\b/);
    await press(person.doctor.rehearsal, /^Yes\b/);
    await expect(does).toHaveText("Press Cue stack 2 in Execute.");
    await expect(view.getByText("Step 1 of 3", { exact: true })).toHaveCount(1);
    await checkLayout(page, "Doctor, a step");
    const other = await context.newPage();
    await other.goto(`/?engine=ws://${engine}/api`);
    const second = doctorIn(other);
    await second.open();
    await expect(second.does, "2 windows show the same step").toHaveText("Press Cue stack 2 in Execute.");
    await person.act();
    for (const { does: step } of [person.doctor, second]) await expect(step).toHaveText("Press Blackout.");
    await other.close();
    const lit = await spanOf(() => clock.advance(SPAN_MS));
    expect(lit.usb.values).not.toEqual(dark.usb.values);
    const [usbFrom, stripsFrom] = [of(devices.usb.name).length, of(devices.strips.name).length];
    expect(await person.follow()).toEqual(["Press Blackout.", "Press Blackout again."]);
    expect(washIn(of(devices.usb.name).slice(usbFrom - 1)), "1/27 goes to 0 and back").toEqual([255, 0, 255]);
    expect(lightIn(of(devices.strips.name).slice(stripsFrom - 1)), "the strips go to 0 and back").toEqual([true, false, true]);
    await expectResult("Right");
    await expect(view.getByText("Up to the light. You looked at it.")).toHaveCount(1);
    await checkLayout(page, "Doctor, a result");
    await press(view, "Close");
    await expect(view.getByText("Ready", { exact: true })).toHaveCount(1);
    await expect(doctorButton(page)).toContainText("Ready");

    // The cable of the adapter. Doctor asks for the rehearsal only one time.
    await person.doctor.start(NAMES["adapter-cable"]);
    await expect(does).toHaveText(/^Pull the USB cable\b/);
    await person.act();
    const without = await spanOf(() => clock.advance(SPAN_MS, USB_GONE), USB_GONE);
    expect({ usb: without.usb.count, strips: without.strips.values }, "only the LED strips get frames").toEqual({ usb: 0, strips: lit.strips.values });
    expect(await person.follow()).toEqual([expect.stringMatching(/^Put the USB cable in again\.$/)]);
    await expectResult("Right");
    const after = await spanOf(() => clock.advance(SPAN_MS));
    expect({ usb: after.usb.values, strips: after.strips.values }, "the outputs send the same values as before the checks").toEqual({ usb: lit.usb.values, strips: lit.strips.values });

    // The file has the facts and no verdict. A new engine calculates the same results from it.
    const results = join(folder!, "results.jsonl");
    await afterFile(results, () => readFileSync(results, "utf8"), "the file has the end of each check").toMatch(/blackout[^]*adapter-cable/);
    const text = readFileSync(results, "utf8");
    for (const line of text.trimEnd().split("\n")) expect(JSON.parse(line)).toEqual(expect.any(Object));
    expect(text).not.toMatch(/Not right|Right|Good enough|Not known/);
    await own.end();
    await own.startAgain();
    await expect(page.getByTestId("status")).toHaveText("disconnected");
    await page.clock.runFor(RETRY_MS);
    await expect(page.getByTestId("status")).toHaveText("connected");
    await press(view, "All checks");
    for (const name of [NAMES.blackout, NAMES["adapter-cable"]]) await expect(view.getByRole("button", { name: new RegExp(`^${name}`) })).toContainText(/\bRight\b/);
    await testInfo.attach("Doctor after a new start", { body: await page.screenshot(), contentType: "image/png" });
  });
});

for (const [fault, { check, finds, extra = {}, dark, ready, work, mend, then, ...trouble }] of Object.entries(FAULTS))
  test.describe(() => {
    test.use({ extra });
    test(`Doctor finds the fault ${fault}: the result is Not right with ${Object.keys(finds).join(" and ")}, and the outputs send the same values as before`, { tag: work ? ALONE : dark ? LIGHT : TAGS }, async ({ rig, show, doctor: folder, spanOf }) => {
      const { page, clock } = rig;
      await (dark ? openDesk(rig) : light({ ...rig, show }));
      const first = await spanOf(() => clock.advance(SPAN_MS));
      expect({ usb: first.usb.values, strips: first.strips.values }).toEqual(dark ? DARK : { usb: [UV_WASH], strips: [RED_LINE] });
      await ready?.(rig);
      const before = await spanOf(() => clock.advance(SPAN_MS));
      const person = personAt(rig, trouble);
      const { view, does, result, expectResult } = person.doctor;
      await work?.(rig);
      await person.doctor.open();
      if (work) {
        // The desk decides alone: it shows the fault, and asks nothing for it.
        await press(person.doctor.found, new RegExp(`^${NAMES[check]}`));
        await expect(does).toHaveCount(0);
      } else if (check === "tonight") {
        await person.answer();
        await expect(doctorButton(page)).toContainText("Not right");
      } else {
        await person.begin(NAMES[check]);
        await person.follow();
      }
      if ("never" in finds) {
        // The adapter never answers. No event ends the step: the operator says that nothing changed, and the desk says what is missing.
        await expect(does).toHaveText("Put the USB cable in again.");
        await press(view, "Nothing changed");
        await expect(view.getByText("The desk did not see: DMX USB Pro: connected.")).toHaveCount(1);
        await press(view, /^End with Not right\b/);
      }
      await expectResult("Not right");
      for (const [rule, says] of Object.entries(finds)) await expect(result.getByRole("group", { name: rule === "never" ? "Nothing changed" : rule, exact: true }), `the rule ${rule}`).toContainText(says);
      if ("never" in finds) {
        const open = view.getByText("DMX USB Pro is not connected. Put the USB cable in.");
        await expect(open, "the line stays until the adapter is back").toHaveCount(1);
        await person.plugIn();
        await expect(open).toHaveCount(0);
      }
      await mend?.(rig);
      await person.frames();
      const after = await spanOf(() => clock.advance(SPAN_MS));
      expect({ usb: after.usb.values, strips: after.strips.values }, "the outputs send the same values as before the check").toEqual({ usb: before.usb.values, strips: before.strips.values });
      if (!then) return;
      // He accepts the answer or allows the number. The same facts then give another result, and the outputs do not change.
      const [rule] = Object.keys(finds);
      const at = result.getByRole("group", { name: rule, exact: true });
      if (then.limit) await expect(at.getByText("first value", { exact: true })).not.toHaveCount(0);
      await expect(at.getByRole("button", { name: then.press }), "the operator can accept it").toHaveCount(1);
      await press(at, then.press);
      await expectResult(then.result);
      if (then.limit) {
        const limits = join(folder!, "own.rules");
        await afterFile(limits, () => readFileSync(limits, "utf8"), "the limit of the operator is in his own file").toMatch(then.limit);
      }
      const same = await spanOf(() => clock.advance(SPAN_MS));
      expect({ usb: same.usb.values, strips: same.strips.values }).toEqual({ usb: before.usb.values, strips: before.strips.values });
      if (check !== "blackout") return;
      // What he accepted is no fault of the show of tonight.
      await press(view, "Close");
      await person.answer();
      await expect(doctorButton(page)).toContainText("Ready");
    });
  });

for (const fault of ["computer-busy", "other-output-stops"])
  test.describe(() => {
    const { check, before, work } = FAULTS[fault];
    // The rules of the desk, without the rules that find missed frames and a busy computer.
    test.use({
      engineRules: async ({}, use, testInfo) => {
        const file = testInfo.outputPath("engine-rules.txt");
        const rules = readFileSync("crates/projection/src/default.rules", "utf8").split("\n");
        writeFileSync(file, rules.filter((line) => !/^rule (?:Misses frames|Computer is busy) /.test(line)).join("\n"));
        await use(file);
      },
    });
    test(`The operator has his own rules with no rule for missed frames: with the fault ${fault}, Doctor gives Not known and not Right`, { tag: ALONE }, async ({ rig, show }) => {
      await light({ ...rig, show });
      await rig.clock.advance(SPAN_MS);
      const person = personAt(rig, { before });
      const { view, expectResult } = person.doctor;
      await work?.(rig);
      await person.doctor.open();
      if (work) {
        await press(view, "All checks");
        await press(view, new RegExp(`^${NAMES[check]}`));
      } else {
        await person.begin(NAMES[check]);
        await person.follow();
      }
      await expectResult("Not known");
    });
  });

test("End step while Blackout is on: Doctor says that Blackout is still on until the operator presses it, and a step with no answer gives Not known", { tag: TAGS }, async ({ rig, show, spanOf }) => {
  const { page, clock } = rig;
  await light({ ...rig, show });
  const before = await spanOf(() => clock.advance(SPAN_MS));
  const person = personAt(rig);
  const { view, does, question, result, expectResult } = person.doctor;
  const open = view.getByText("Blackout is still on. Press Blackout.");
  await person.doctor.open();
  await person.begin(NAMES.blackout);
  await person.act();
  await expect(question).toHaveCount(1);
  await press(view, "End step");
  await expect(question).toHaveCount(0);
  await expect(open).toHaveCount(1);
  const dark = await spanOf(() => clock.advance(SPAN_MS));
  expect({ usb: dark.usb.values, strips: dark.strips.values }).toEqual({ usb: [AT_REST], strips: [[]] });
  await expect(open, "the line stays while Blackout is on").toHaveCount(1);
  await pressBlackout(page, false);
  await person.frames();
  await expect(open).toHaveCount(0);
  const after = await spanOf(() => clock.advance(SPAN_MS));
  expect({ usb: after.usb.values, strips: after.strips.values }).toEqual({ usb: before.usb.values, strips: before.strips.values });

  await person.doctor.start(NAMES.blackout);
  await expect(does).toHaveText("Press Blackout.");
  await person.act();
  await press(view, "I did not see this");
  await expect(does).toHaveText("Press Blackout again.");
  await person.act();
  await expectResult("Not known");
  await expect(result).toContainText("You did not see it.");
});

test.describe(() => {
  test.use({ extra: { looks: WASH_ONLY, execute: placesOf(1) } });
  test("A cue stack lights only the UV wash: Doctor asks only for this light, and names each light that was dark before Blackout", { tag: TAGS }, async ({ rig }) => {
    const dark = ["Mover", "Ball", "Strobe", "LED Matrix line 1", "LED Matrix line 2", "LED Matrix line 3", "LED Matrix line 4"];
    await openDesk(rig);
    const person = personAt(rig);
    const { view, does, question, result, expectResult } = person.doctor;
    await person.doctor.open();
    await person.answer();
    await person.begin(NAMES.blackout);
    await expect(does).toHaveText("Press Cue stack 1 in Execute.");
    await person.act();
    await person.act();
    await expect(question).toHaveCount(1);
    await expect(question.locator("button[aria-pressed]"), "the picture has only the light that was on").toHaveText(["UV wash"]);
    await person.follow();
    await expectResult("Not known");
    for (const name of dark) await expect(result).toContainText(`${name}: it was dark before Blackout`);
    await expect(result).not.toContainText("UV wash: it was dark");
    await press(view, "Close");
    await expect(view.getByText(/Not seen in Blackout: /)).toHaveText(new RegExp(dark.join(".*")));
  });
});

/** An FX with a script on the 4 LED Matrix lines, whose lights are the last 320 of the rig. */
const scriptOn = (gives: string) => ({ group: "Strips", kind: { Script: { file: "huesinglecolor.js", colours: Array(5).fill({ red: 100, green: 100, blue: 100 }), settings: {}, turn: "None", mirror: { horizontal: false, vertical: false, blend: "Flip" }, on_beat: null, white: "Rgb", gives, join: "Normal" } }, speed: 100, size: 100 });
/** What the values of the cue give below the script: the colour of the strips at 0%, or nothing. */
const BELOW = { Colour: [], Brightness: cue(18, 320, 0, 0, { colour: { red: 100, green: 100, blue: 100 } }).entries };
for (const [gives, entries] of Object.entries(BELOW))
  test.describe(() => {
    const strips = { groups: [{ name: "Strips", members: [6, 7, 8, 9].map((fixture) => ({ Fixture: { fixture } })) }] };
    test.use({ extra: { ...strips, looks: [...WASH_ONLY, ...stackOf(2, { ...cue(1, 1, 0), entries, fx: [scriptOn(gives)] })], execute: placesOf(1, 2) } });
    test(`Doctor names the cue stack whose script gives the ${gives} of 4 strips, and not the one with 1 light`, { tag: TAGS }, async ({ rig, spanOf }) => {
      await openDesk(rig);
      const person = personAt(rig);
      await person.doctor.open();
      await person.answer();
      await person.begin(NAMES.blackout);
      await expect(person.doctor.does).toHaveText("Press Cue stack 2 in Execute.");
      await person.act();
      const { usb, strips } = await spanOf(() => rig.clock.advance(SPAN_MS));
      expect(usb.values, "only the script gives light").toEqual([AT_REST]);
      expect(strips.values).not.toEqual([[]]);
      await expect(person.doctor.does).toHaveText("Press Blackout.");
    });
  });

test.describe(() => {
  test.use({ extra: ONE_SONG });
  test("No to the rehearsal, or PERFORM on: Doctor starts no check, and both outputs send the same values. After PERFORM a check that was open asks for the rehearsal again. The question names what plays: a cue stack, the show of a song, or both", { tag: [...TAGS, "@STATE-DESIGN"] }, async ({ rig, show, spanOf }) => {
    const { engine, clock } = rig;
    await light({ ...rig, show });
    const before = await spanOf(() => clock.advance(SPAN_MS));
    const { view, does, rehearsal, open, start } = doctorIn(rig.page);
    await open();
    await start(NAMES["adapter-cable"]);
    await expect(rehearsal).toContainText("Cue stack 1");
    await expect(does, "the step waits for the answer").toHaveCount(0);
    await press(rehearsal, /^No\b/);
    await expect(rehearsal).toHaveCount(0);
    await expect(view.getByText("This check is for a rehearsal. Doctor starts nothing now.")).toHaveCount(1);
    await expect(does).toHaveCount(0);

    // PERFORM ends the permission of the rehearsal.
    await start(NAMES["adapter-cable"]);
    await press(rehearsal, /^Yes\b/);
    await expect(does).toHaveText(/^Pull the USB cable\b/);
    await perform(engine, true);
    await clock.advance(SPAN_MS);
    await expect(view.getByText(/PERFORM is on/)).toHaveCount(1);
    await expect(does).toHaveCount(0);
    await perform(engine, false);
    await clock.advance(SPAN_MS);
    await expect(rehearsal, "Doctor asks again before it takes a connection").toHaveCount(1);
    await expect(does).toHaveCount(0);
    await press(rehearsal, /^No\b/);
    await expect(rehearsal).toHaveCount(0);

    await perform(engine, true);
    await clock.advance(SPAN_MS);
    await expect(view.getByText(/PERFORM is on/)).toHaveCount(1);
    const reply = await request(engine, { Doctor: { Start: { check: "blackout" } } } as unknown as Parameters<typeof request>[1]);
    expect(JSON.stringify(reply), "the engine refuses the start").toContain("DoctorReads");
    await expect(does).toHaveCount(0);
    const after = await spanOf(() => clock.advance(SPAN_MS));
    expect({ usb: after.usb.values, strips: after.strips.values }).toEqual({ usb: before.usb.values, strips: before.strips.values });

    // STATE-DESIGN: the operator plays the open song, and then he stops the cue stack. Doctor names each of them.
    const { page } = rig;
    await perform(engine, false);
    await showLayout(page, "Song");
    const play = page.getByRole("button", { name: "Play", exact: true });
    await play.click();
    await expect(play).toHaveAttribute("aria-pressed", "true");
    await clock.advance(SPAN_MS);
    await start(NAMES["adapter-cable"]);
    await expect(rehearsal.getByText("Cue stack 1 and the show of Friday play now.", { exact: true }), "the cue stack and the song play").toHaveCount(1);
    await toggle(page, 1, false);
    await clock.advance(SPAN_MS);
    await expect(rehearsal.getByText("The show of Friday plays now.", { exact: true }), "only the song plays").toHaveCount(1);
  });
});

/** What Doctor waits for: the rehearsal question of a check, a step of a check, or nothing. */
type Waits = { asks: string } | { runs: string } | "Nothing";
const [CABLE, PLACES, BLACK] = ["adapter-cable", "rig-lights", "blackout"] as const;
const begins = (check: string) => ({ Start: { check } });
const says = (check: string, yes: boolean) => ({ Rehearsal: { check, yes } });
/** STATE-DESIGN: what 2 windows send, and what Doctor waits for after it. The check Blackout of this test takes nothing away. */
const ASKING: Array<{ when: string; acts: Array<object | "PERFORM">; then: Waits }> = [
  { when: "the second window starts another check", acts: [begins(CABLE), begins(PLACES)], then: { asks: PLACES } },
  { when: "Yes comes for the check from before", acts: [begins(CABLE), begins(PLACES), says(CABLE, true)], then: { asks: PLACES } },
  { when: "No comes for the check from before", acts: [begins(CABLE), begins(PLACES), says(CABLE, false)], then: { asks: PLACES } },
  { when: "Yes comes for the check of the question", acts: [begins(CABLE), begins(PLACES), says(PLACES, true)], then: { runs: PLACES } },
  { when: "No comes for the check of the question", acts: [begins(CABLE), begins(PLACES), says(PLACES, false)], then: "Nothing" },
  { when: "Yes comes with no question", acts: [says(CABLE, true)], then: "Nothing" },
  { when: "No to a question from before gives no permission and takes none away", acts: [begins(CABLE), says(CABLE, false), says(CABLE, true)], then: "Nothing" },
  { when: "a check that takes nothing starts", acts: [begins(CABLE), begins(BLACK)], then: { runs: BLACK } },
  { when: "a check that takes nothing starts, and Yes comes for the check from before", acts: [begins(CABLE), begins(BLACK), says(CABLE, true)], then: { runs: BLACK } },
  { when: "PERFORM goes on and off while a check asks", acts: [begins(CABLE), "PERFORM"], then: "Nothing" },
  { when: "PERFORM goes on and off while a check runs", acts: [begins(CABLE), says(CABLE, true), "PERFORM"], then: { asks: CABLE } },
  { when: "Yes and No come for another check while the check that asks runs", acts: [begins(CABLE), says(CABLE, true), "PERFORM", says(PLACES, true), says(PLACES, false)], then: { asks: CABLE } },
  { when: "Yes comes for the check that runs", acts: [begins(CABLE), says(CABLE, true), "PERFORM", says(CABLE, true)], then: { runs: CABLE } },
];

test.describe(() => {
  test.use({
    extra: { ...ONE_SONG, looks: WASH_ONLY, execute: placesOf(1) },
    doctorChecks: async ({}, use, testInfo) => {
      const folder = testInfo.outputPath("checks");
      cpSync("doctor", folder, { recursive: true });
      const blackout = join(folder, "blackout.check");
      writeFileSync(blackout, readFileSync(blackout, "utf8").replace("takes light\n", ""));
      await use(folder);
    },
  });
  for (const { when, acts, then } of ASKING)
    test(`The rehearsal question of Doctor is for 1 check: ${when}`, { tag: ["@STATE-DESIGN"] }, async ({ rig }) => {
      const { engine, clock } = rig;
      await openDesk(rig);
      await clock.advance(SPAN_MS);
      const { doctor } = await query(engine);
      const nameOf = (id: string) => doctor!.checks.find((check) => check.id === id)!.name;
      for (const act of acts) {
        if (act === "PERFORM") {
          for (const on of [true, false]) {
            await perform(engine, on);
            await clock.advance(SPAN_MS);
          }
        } else expect(await request(engine, { Doctor: act } as unknown as Parameters<typeof request>[1]), JSON.stringify(act)).toBe("Accepted");
        await clock.advance(SPAN_MS / 10);
      }
      const now = (await query(engine)).doctor!.now as unknown;
      if (then === "Nothing") expect(now, when).toBe("Nothing");
      else if ("asks" in then) expect(now, when).toMatchObject({ Rehearsal: { check: then.asks, name: nameOf(then.asks) } });
      else expect(now, when).toMatchObject({ Step: { name: nameOf(then.runs) } });
    });

  for (const [answer, word] of [["Yes", /^Yes\b/], ["No", /^No\b/]] as const)
    test(`2 windows: the first window still shows the rehearsal question of a check, and the second window starts another one. ${answer} in the first window is for its check only: Doctor asks for the other one, no step shows, and both outputs send the same values. Yes then starts the other check`, { tag: ["@STATE-DESIGN"] }, async ({ rig, context, spanOf }) => {
      const { page, engine, clock } = rig;
      const pictures = await latePictures(page, engine);
      await openDesk(rig);
      const [first, other] = [doctorIn(page), await context.newPage()];
      await other.goto(`/?engine=ws://${engine}/api`);
      const second = doctorIn(other);
      // Both devices send before the check starts.
      await clock.advance(SPAN_MS);
      const before = await spanOf(() => clock.advance(SPAN_MS));
      for (const each of [first, second]) await each.open();
      await first.start(NAMES[CABLE]);
      await expect(first.rehearsal).toContainText(NAMES[CABLE]);
      await expect(second.rehearsal).toContainText(NAMES[CABLE]);
      // The question of the first check has no button All checks, so the second window starts the other check with its own request.
      pictures.hold();
      expect(await request(engine, { Doctor: begins(PLACES) } as unknown as Parameters<typeof request>[1])).toBe("Accepted");
      await expect(second.rehearsal).toContainText(NAMES[PLACES]);
      await expect(first.rehearsal, "the picture of the first window is late").toContainText(NAMES[CABLE]);
      await press(first.rehearsal, word);
      await afterRequests(async () => ((await query(engine)).doctor!.now as { Rehearsal?: { name: string } }).Rehearsal?.name, { message: `Doctor still asks after ${answer} for the other check` }).toBe(NAMES[PLACES]);
      pictures.show();
      for (const each of [first, second]) {
        await expect(each.rehearsal).toContainText(NAMES[PLACES]);
        await expect(each.does).toHaveCount(0);
      }
      const after = await spanOf(() => clock.advance(SPAN_MS));
      expect({ usb: after.usb.values, strips: after.strips.values }).toEqual({ usb: before.usb.values, strips: before.strips.values });
      await press(first.rehearsal, /^Yes\b/);
      for (const each of [first, second]) await expect(each.rehearsal).toHaveCount(0);
      expect((await query(engine)).doctor!.now).toMatchObject({ Step: { name: NAMES[PLACES] } });
    });
});

test("1 late press of 10 is no fault, and 2 late presses of 10 are one: the desk decides alone, and both outputs send the same values", { tag: ALONE }, async ({ rig, show, spanOf }) => {
  const { page, clock } = rig;
  await light({ ...rig, show });
  const before = await spanOf(() => clock.advance(SPAN_MS));
  const { view, found, question, result, open, expectResult } = doctorIn(page);
  const presses = found.getByRole("button", { name: new RegExp(`^${NAMES["press-to-output"]}`) });

  // The strips have the last press late. The late frame is also a missed frame of the full evening, so the test looks only at the presses.
  await pressWash(rig, pressesWith(10, 1));
  await open();
  await press(view, "All checks");
  await press(view, new RegExp(`^${NAMES["press-to-output"]}`));
  await expectResult("Right");
  await expect(result).toContainText("Up to the output. Nobody looked at the lights.");
  await expect(result).toContainText(/development build/);
  await press(view, "Close");
  await expect(presses).toHaveCount(0);
  await doctorButton(page).click();
  await expect(view).toHaveCount(0);

  // The last 10 presses count, so the late press before is one of them.
  await pressWash(rig, pressesWith(2, 1));
  await open();
  await expect(presses).toContainText("2 of 10 presses came late");
  await presses.click();
  await expectResult("Not right");
  await expect(question).toHaveCount(0);
  const after = await spanOf(() => clock.advance(SPAN_MS));
  expect({ usb: after.usb.values, strips: after.strips.values }).toEqual({ usb: before.usb.values, strips: before.strips.values });
});

test.describe(() => {
  test.use({ extra: ONE_SONG, build: BUILD });
  test("The cable comes out while PERFORM is on, and the operator presses Keep this: Doctor asks only after PERFORM, from the memory of the operator, with no change at the outputs. With Facts off a lost cable leaves no question", { tag: ALONE }, async ({ rig, show, doctor: folder, spanOf }) => {
    const { page, engine, clock } = rig;
    await light({ ...rig, show });
    const before = await spanOf(() => clock.advance(SPAN_MS));
    const { lamp } = FAULTS["light-goes-dark"];
    const person = personAt(rig, lamp ? { lamp } : {});
    const { view, does, question, rehearsal, later, mark, facts, result, expectResult } = person.doctor;
    const same = async (what: string) => {
      const now = await spanOf(() => clock.advance(SPAN_MS));
      expect({ usb: now.usb.values, strips: now.strips.values }, what).toEqual({ usb: before.usb.values, strips: before.strips.values });
    };
    await person.doctor.open();
    await person.answer();

    await perform(engine, true);
    await clock.advance(SPAN_MS);
    await expect(view.getByText(/PERFORM is on/)).toHaveCount(1);
    await person.pullOut();
    const without = await spanOf(() => clock.advance(SPAN_MS, USB_GONE), USB_GONE);
    expect({ usb: without.usb.count, strips: without.strips.values }, "only the LED strips get frames").toEqual({ usb: 0, strips: before.strips.values });
    await person.plugIn();
    await keepThis(page);
    await expect(view.getByText("For later: 2", { exact: true })).toHaveCount(1);
    for (const asks of [question, does, rehearsal, later, mark]) await expect(asks, "Doctor asks nothing while PERFORM is on").toHaveCount(0);
    await same("the outputs send the values of before the cable came out");

    await perform(engine, false);
    await clock.advance(SPAN_MS);
    await expect(doctorButton(page)).toContainText("From the show: 2");
    for (const asks of [question, does, rehearsal, mark]) await expect(asks, "a question comes only after a press").toHaveCount(0);
    // STATE-DESIGN: a check asks for the rehearsal, and another window opens the memory of the check: the question goes. End gives the things for later back.
    const doctorDoes = async (act: object | "End") => expect(await request(engine, { Doctor: act } as unknown as Parameters<typeof request>[1]), JSON.stringify(act)).toBe("Accepted");
    await doctorDoes({ Start: { check: "adapter-cable" } });
    await expect(rehearsal).toHaveCount(1);
    await doctorDoes({ Remember: { check: "adapter-cable" } });
    await expect(rehearsal).toHaveCount(0);
    await doctorDoes("End");
    await press(later, /DMX USB Pro: not connected/);
    expect(await person.follow(), "the operator does nothing: he remembers").toEqual([]);
    await expect(rehearsal).toHaveCount(0);
    await expectResult("Not right");
    await expect(result.getByRole("group", { name: "Not kept", exact: true })).toContainText("the lights did not keep their light");
    await expect(result).toContainText("Up to the light, from your memory.");
    await expect(result).toContainText(`build ${BUILD}`);
    await press(view, "Close");
    await expect(doctorButton(page)).toContainText(/Not right|From the show: 1/);

    // The cue stack stops from another place while the operator holds the button down: his press still counts.
    await useLayout(page, "Show");
    await later.getByRole("button", { name: /You pressed Keep this$/ }).hover();
    await page.mouse.down();
    const { play } = (await query(engine)).state.plays.find(({ stack: look }) => look === 1)!;
    expect(await send(engine, { StopPlay: { play } })).toBe("Accepted");
    await expect(stack(page, 1)).toHaveAttribute("aria-pressed", "false");
    await person.frames();
    await page.mouse.up();
    await expect(mark).toHaveCount(1);
    await toggle(page, 1, true);
    await press(mark, "Late");
    await expect(mark).toHaveCount(0);
    await expect(later).toHaveCount(0);
    const results = join(folder!, "results.jsonl");
    await afterFile(results, () => readFileSync(results, "utf8"), "the file has what the operator said of the moment").toMatch(/"Late"/);
    const kept = readFileSync(results, "utf8").trimEnd().split("\n").find((line) => line.includes('"Late"'));
    for (const part of ["Cue stack 1", "DMX USB Pro"]) expect(kept, "with what played and what each output sent").toContain(part);

    // The next agent reads the fault in a few lines, with no private data. Before a release each check that nobody did is open.
    const lines = told(folder!);
    expect(lines.length).toBeLessThanOrEqual(20);
    expect(lines.filter((line) => line.includes("adapter-cable")).join("\n")).toMatch(/Not kept/);
    expect(lines.join("\n")).not.toContain(USB_SERIAL);
    expect(told(folder!, "--release").filter((line) => line.includes("blackout")).join("\n")).toMatch(/\bopen\b/);

    // With Facts off the desk keeps nothing of the normal work.
    await expect(facts).toHaveAttribute("aria-pressed", "true");
    await facts.click();
    await expect(facts).toHaveAttribute("aria-pressed", "false");
    await person.pullOut();
    await person.plugIn();
    await same("the cable is in again");
    await expect(later).toHaveCount(0);
    await expect(doctorButton(page)).not.toContainText("From the show");
  });
});

test.describe(() => {
  test.use({ extra: { looks: ALL, execute: placesOf(2) } });
  test("The operator presses Blackout in the sound check: Doctor asks 1 question from his memory, and asks for Blackout again only after a change of Patch", { tag: ALONE }, async ({ rig, spanOf }) => {
    const { page, engine, clock } = rig;
    await openDesk(rig);
    await toggle(page, 2, true);
    const lit = await spanOf(() => clock.advance(SPAN_MS));
    const person = personAt(rig);
    const { view, does, question, rehearsal, expectResult } = person.doctor;
    await pressBlackout(page, true);
    await person.frames();
    const dark = person.looks();
    expect(Object.values(dark), "each light is dark").not.toContain(true);
    await pressBlackout(page, false);
    await person.frames();

    await person.doctor.open();
    await person.answer();
    await press(view, "Answer 1 question");
    await expect(question).toHaveAccessibleName("Press each light that still glows.");
    for (const asks of [does, rehearsal]) await expect(asks).toHaveCount(0);
    await person.answer(dark);
    await expectResult("Right");
    await expect(view.getByText("Up to the light, from your memory.")).toHaveCount(1);
    const after = await spanOf(() => clock.advance(SPAN_MS));
    expect({ usb: after.usb.values, strips: after.strips.values }).toEqual({ usb: lit.usb.values, strips: lit.strips.values });
    await press(view, "Close");
    await expect(doctorButton(page)).toContainText("Ready");
    await expect(view.getByText("All parts are there"), "a part that the show does not need is not there").toHaveCount(0);
    await expect(view.getByText(/APC mini mk2.* is not there/)).toHaveCount(1);

    // The answer for the UV wash is old: its light comes from other channels now.
    expect(await send(engine, { Move: { fixture: WASH_FIXTURE, at: { universe: 1, address: 200 } } })).toBe("Accepted");
    await person.frames();
    await expect(doctorButton(page)).toContainText("Open: Blackout");
    await expect(view.getByText("New: Patch changed.", { exact: true })).toHaveCount(1);
  });
});

// The light of Doctor (@DOCTOR-LIGHT). Its press has the act "Light" in the API, and the engine refuses it with DoctorNeedsQuiet.

/** The fixtures that give light, and so the lights of Doctor. */
const LAMPS = LIGHTS.filter((name) => name !== "Haze");
const LAMPS_OF = { usb: LAMPS.filter((lamp) => DMX_LIGHTS.includes(lamp)), strips: STRIPS };
/** Cue stack 2 has each light at full in white, as Doctor lights it: the lights 1 to 3, then the ones after the Haze. */
const WHITE = stackOf(2, { ...cue(1, 3, 100), entries: [[1, 3], [5, 333]].flatMap(([from, count]) => cue(from, count, 100, 0, { colour: { red: 100, green: 100, blue: 100 } }).entries) });
/** The last frame of each device. */
const lastFrames = ({ frames, devices }: Rig) => Object.fromEntries(Object.entries(devices).map(([device, { name }]) => [device, frames().filter((frame) => frame.device === name).at(-1)!.channels])) as Record<keyof Rig["devices"], number[]>;
/** The channels above 0 in the last frame of each device. */
const lastLit = (rig: Rig) => Object.fromEntries(Object.entries(lastFrames(rig)).map(([device, channels]) => [device, [lit(channels)]]));
const inLamp = (lamp: string, at: number) => at >= CHANNELS[lamp][0] - 1 && at < CHANNELS[lamp][0] - 1 + CHANNELS[lamp][1];
const valuesIn = ({ usb, strips }: Span) => ({ usb: usb.values, strips: strips.values });
/** The fixtures of `lamps` that have other values in `now` than in `before`. A channel of no fixture has its number. */
const changedIn = (lamps: string[], before: number[], now: number[]) => [...new Set(now.flatMap((value, at) => (value === before[at] ? [] : [lamps.find((lamp) => inLamp(lamp, at)) ?? `channel ${at + 1}`])))];

test.describe(() => {
  test.use({ extra: { looks: WHITE, execute: placesOf(2) } });
  test("Doctor lights each light one time, one after the other and not in the order of Patch, and the operator presses the light that he sees, also 2 times: only the channels of 1 light change at a time, to the values of full white in a cue, and the last frame is the frame before the first", { tag: LIGHT }, async ({ rig }) => {
    const { page, clock, devices, frames } = rig;
    await openDesk(rig);
    await toggle(page, 2, true);
    await clock.advance(SPAN_MS);
    const white = lastFrames(rig);
    await toggle(page, 2, false);
    await clock.advance(SPAN_MS);
    const dark = lastFrames(rig);
    expect(changedIn(LAMPS_OF.usb, dark.usb, white.usb).sort(), "the cue lights each light of the DMX USB Pro").toEqual([...LAMPS_OF.usb].sort());
    const from = frames().length;

    // The second press of an answer is no answer for the next light.
    const person = personAt(rig, { twice: true });
    await person.doctor.open();
    await person.begin(NAMES["rig-lights"]);
    expect(await person.follow(), "1 press permits the light").toEqual([`Press Light ${LAMPS.length} lights.`]);
    await person.doctor.expectResult("Right");
    await clock.advance(SPAN_MS);
    const got = frames().slice(from);
    const order = got.flatMap(({ device, channels }) => (["usb", "strips"] as const).filter((at) => devices[at].name === device).flatMap((at) => changedIn(LAMPS_OF[at], dark[at], channels)));
    expect([...new Set(order)], "the next light is not the next name in the picture").not.toEqual(LAMPS);
    for (const device of ["usb", "strips"] as const) {
      const lamps = LAMPS_OF[device];
      const [rest, full] = [dark[device], white[device]];
      const light = (channels: number[]) => {
        const changed = changedIn(lamps, rest, channels);
        const [lamp] = changed;
        if (lamp === undefined) return "";
        return changed.length === 1 && lamps.includes(lamp) && channels.every((value, at) => value === (inLamp(lamp, at) ? full : rest)[at]) ? lamp : `other values at ${changed.join(", ")}`;
      };
      const lit = changesIn(got.filter((frame) => frame.device === devices[device].name), light);
      expect(lit.filter(Boolean).sort(), `each light of ${device} one time, alone and as in the cue`).toEqual([...lamps].sort());
      expect(lit.at(-1), "the last frame is the frame before the first").toBe("");
    }
    await checkLayout(page, "the result of the lights");
  });
});

/** What the page says after a quit. */
const QUIT = "Bossylights quit: all outputs are dark";
/** What ends the light of Doctor: what the operator does, what both outputs send then when it is not what they sent before, and how he takes it back. `there` is the window in which he permitted the light. After an end that `quits` there is no engine. */
const ENDS: Record<string, { act: (rig: Rig, there: Rig["page"]) => Promise<unknown>; now?: { usb: number[][][]; strips: number[][][] }; back?: (rig: Rig) => Promise<unknown>; window?: true; quits?: true }> = {
  Blackout: { act: ({ page }) => pressBlackout(page, true), now: DARK, back: ({ page }) => pressBlackout(page, false) },
  "a cue stack": { act: ({ page }) => toggle(page, 1, true), now: { usb: [UV_WASH], strips: [RED_LINE] }, back: ({ page }) => toggle(page, 1, false) },
  "End step": { act: ({ page }) => press(doctorIn(page).view, "End step") },
  PERFORM: { act: ({ engine }) => perform(engine, true), back: ({ engine }) => perform(engine, false) },
  "a change of Patch": { act: ({ engine }) => send(engine, { Move: { fixture: WASH_FIXTURE, at: { universe: 1, address: 200 } } }) },
  "a lost window": { act: (_, there) => there.close(), window: true },
  "a quit": { act: ({ engine }) => request(engine, "Stop"), now: DARK, quits: true },
};
for (const [end, { act, now, back, window, quits }] of Object.entries(ENDS))
  test.describe(() => {
    test.use({ extra: ONE_SONG });
    test(`The light of Doctor ends with ${end}: 1 light changes beside the red line of the programmer, then both outputs send the same values as before, the light does not come back, and Load says that no press waits`, { tag: [...LIGHT, "@STATE-DESIGN"] }, async ({ rig, show, context, spanOf }) => {
      const { page, engine, clock } = rig;
      await light({ ...rig, show });
      await toggle(page, 1, false);
      const before = await spanOf(() => clock.advance(SPAN_MS));
      expect(valuesIn(before)).toEqual({ usb: [AT_REST], strips: [RED_LINE] });
      const rest = lastFrames(rig);

      const there = window ? await context.newPage() : page;
      if (window) await there.goto(`/?engine=ws://${engine}/api`);
      const person = personAt({ ...rig, page: there });
      await person.doctor.open();
      await person.begin(NAMES["rig-lights"]);
      /** The colour of each light in the Visualizer of the layout Show. */
      const drawn = async () => {
        await settled(page);
        return averagesOf(page, LAMPS.map((name) => page.getByRole("region", { name: "Visualizer", exact: true }).locator(`[data-fixture="${name}"]`)));
      };
      const dark = await drawn();
      await person.act();
      await clock.advance(SPAN_MS);
      const lit = lastFrames(rig);
      const changed = [...changedIn(LAMPS_OF.usb, rest.usb, lit.usb), ...changedIn(LAMPS_OF.strips, rest.strips, lit.strips)];
      expect(changed, "Doctor holds 1 light").toEqual([expect.stringMatching(new RegExp(`^(?:${LAMPS.join("|")})$`))]);
      const shown = await drawn();
      const apart = (at: number) => Math.max(...shown[at].map((part, colour) => Math.abs(part - dark[at][colour])));
      expect(LAMPS.filter((_, at) => apart(at) > 20), "the Visualizer shows the light of Doctor, and no other light changes").toEqual(changed);

      await act(rig, there);
      if (quits) {
        await afterFrames(rig.frames.log, () => lastLit(rig), "the light ended with the engine").toEqual(now);
        // After a quit no view shows light, and Doctor says nothing of a step or of the lights.
        await expect(page.getByTestId("fault-line")).toHaveText(QUIT);
        await expect(page.getByRole("region", { name: "Visualizer", exact: true }).locator("[data-fixture]")).toHaveCount(0);
        await expect(person.doctor.view.getByRole("status")).toHaveText(QUIT);
        for (const old of [person.doctor.does, person.doctor.place, person.doctor.question]) await expect(old, "Doctor asks nothing after a quit").toHaveCount(0);
        await expect(doctorButton(page)).toHaveText("Doctor");
        return;
      }
      await person.frames();
      const after = await spanOf(() => clock.advance(SPAN_MS));
      expect(valuesIn(after), `the light ended with ${end}`).toEqual(now ?? valuesIn(before));
      await back?.(rig);
      await person.frames();
      const last = await spanOf(() => clock.advance(SPAN_MS));
      expect(valuesIn(last), "the light does not come back").toEqual(valuesIn(before));
      // The end of the light is no press, so no output waits for one (STATE-DESIGN).
      await useLayout(page, "Outputs");
      const loads = page.getByTestId("outputs").getByRole("listitem").getByRole("group", { name: "Load", exact: true });
      await expect(loads, "each output has a line of Load").toHaveCount(2);
      for (const load of await loads.all()) await expect(load, `no press waits after the light ended with ${end}`).toContainText("Oldest press: none");
    });
  });

test.describe(() => {
  test.use({ extra: ONE_SONG });
  test("A place in the room of the Visualizer does not end the light of Doctor: X, Enter and Undo in a second window change no channel of an output", { tag: LIGHT }, async ({ rig, show, context, spanOf }) => {
    const { page, engine, clock } = rig;
    await light({ ...rig, show });
    await toggle(page, 1, false);
    await clock.advance(SPAN_MS);
    const rest = lastFrames(rig);
    // The second window selects the Mover before Doctor starts, and shows its X.
    const there = await context.newPage();
    await there.goto(`/?engine=ws://${engine}/api`);
    await useLayout(there, "Programmer");
    await selectFixture(programmerOf(there).getByRole("group", { name: "Fixtures", exact: true }).getByRole("button", { name: "Mover", exact: true }));
    await useLayout(there, "Stage");
    const room = there.getByRole("region", { name: "Visualizer", exact: true });
    await editRoom(room);
    const person = personAt(rig);
    await person.doctor.open();
    await person.begin(NAMES["rig-lights"]);
    await person.act();
    await clock.advance(SPAN_MS);
    const lit = lastFrames(rig);
    expect([...changedIn(LAMPS_OF.usb, rest.usb, lit.usb), ...changedIn(LAMPS_OF.strips, rest.strips, lit.strips)], "Doctor holds 1 light").toHaveLength(1);
    const held = valuesIn(await spanOf(() => clock.advance(SPAN_MS)));
    const acts: Record<string, () => Promise<unknown>> = { "X and Enter": () => typeX(room, "150cm", "1.50 m"), Undo: () => pressUndo(there) };
    for (const [does, act] of Object.entries(acts)) {
      const span = await spanOf(async () => {
        await act();
        await clock.advance(SPAN_MS);
      });
      expect(valuesIn(span), `${does}: each channel of both outputs stays`).toEqual(held);
    }
    await expect(placeXOf(room)).toHaveValue("-4.80 m");
    await expect(person.doctor.question, "Doctor still asks for its light").toHaveCount(1);
  });
});

/** What does not leave the rig free for the light of Doctor: how it starts, what Doctor says, and how the operator ends it. */
const BUSY: Record<string, { start: (rig: Rig) => Promise<unknown>; says: RegExp; end: (rig: Rig) => Promise<unknown> }> = {
  "A cue stack plays": { start: async () => {}, says: /^Press Release all in Execute\. Then Doctor can light the lights\.$/, end: ({ page }) => toggle(page, 1, false) },
  "The Grand Master is at 60 percent": {
    start: async ({ page, engine }) => {
      await toggle(page, 1, false);
      await send(engine, { SetMaster: { level: 153 } });
    },
    says: /Grand Master.* Then Doctor can light the lights\.$/,
    end: ({ engine }) => send(engine, { SetMaster: { level: 255 } }),
  },
};
for (const [busy, { start, says, end }] of Object.entries(BUSY))
  test(`${busy}: Doctor says how to make the rig free and lights nothing, and the engine refuses the light. After that the button is there, and only its press gives light`, { tag: LIGHT }, async ({ rig, show, spanOf }) => {
    const { engine, clock } = rig;
    await light({ ...rig, show });
    await start(rig);
    await clock.advance(SPAN_MS);
    const before = await spanOf(() => clock.advance(SPAN_MS));
    const person = personAt(rig);
    const { view, does } = person.doctor;
    const permit = view.getByRole("button", { name: new RegExp(`^Light ${LAMPS.length} lights\\b`) });
    await person.doctor.open();
    await person.begin(NAMES["rig-lights"]);
    await expect(does).toHaveText(says);
    await expect(permit).toBeDisabled();
    const reply = await request(engine, { Doctor: "Light" } as unknown as Parameters<typeof request>[1]);
    expect(JSON.stringify(reply), "the engine refuses the light").toContain("DoctorNeedsQuiet");
    const refused = await spanOf(() => clock.advance(SPAN_MS));
    expect(valuesIn(refused)).toEqual(valuesIn(before));

    await end(rig);
    await expect(does).toHaveText(`Press Light ${LAMPS.length} lights.`);
    await expect(permit).toBeEnabled();
    await person.frames();
    const open = await spanOf(() => clock.advance(SPAN_MS));
    expect(valuesIn(open), "no light before the press").toEqual({ usb: [AT_REST], strips: [RED_LINE] });
    await person.act();
    await person.frames();
    const lit = await spanOf(() => clock.advance(SPAN_MS));
    expect(valuesIn(lit)).not.toEqual(valuesIn(open));
  });

test("The operator records a cue while Doctor lights a light: the cue has only the light of the programmer, and nothing of Doctor", { tag: LIGHT }, async ({ rig, show, spanOf }) => {
  const { page, clock } = rig;
  await openDesk(rig);
  const person = personAt(rig);
  await person.doctor.open();
  await person.begin(NAMES["rig-lights"]);
  await person.act();
  await person.frames();
  // The light of Doctor is another one than the light of the cue.
  if (person.looks()["UV wash"]) {
    await person.answer();
    await person.frames();
  }
  expect(LAMPS.filter((lamp) => person.looks()[lamp]), "Doctor holds 1 light").toEqual([expect.not.stringMatching(/^UV wash$/)]);
  await record(page, show, "UV wash", 100, 1);
  await person.frames();
  const recorded = await spanOf(() => clock.advance(SPAN_MS));
  expect(valuesIn(recorded), "the cue lights only the UV wash").toEqual({ usb: [UV_WASH], strips: [[]] });
  await toggle(page, 1, false);
  await toggle(page, 1, true);
  await person.frames();
  const again = await spanOf(() => clock.advance(SPAN_MS));
  expect(valuesIn(again)).toEqual({ usb: [UV_WASH], strips: [[]] });
});

/** A channel that is at 255 when Doctor lights the lamp, with its name in the fixture type. */
const FULL_AT: Record<string, [channel: string, name: string]> = {
  Mover: ["1/6", "Spot: Dimmer"],
  "UV wash": ["1/27", "Dimmer"],
  Ball: ["1/36", "Master Dimmer"],
  Strobe: ["1/84", "Warm white"],
  ...Object.fromEntries(STRIPS.map((strip, at) => [strip, [`${at + 2}/4`, "White"]])),
};
/** The lamp of the channel that the programmer holds: LED Matrix line 2, whose White it holds at 0 with the colour red. */
const HELD = "LED Matrix line 2";
test("While Doctor lights a light, Why has Doctor as the first source, with its value before and after the Grand Master, and the programmer below it. The time of the programmer goes on during and after the light, and starts again with a new value after a Release during the light. End step takes the line of Doctor away", { tag: [...LIGHT, "@WHY-SOURCES"] }, async ({ rig, show }) => {
  const { page, clock } = rig;
  let heldOn = await starting(clock, () => light({ ...rig, show }));
  await toggle(page, 1, false);
  await clock.advance(SPAN_MS);
  const why = page.getByRole("region", { name: "Why", exact: true });
  const [noteOfDoctor, noteOfProgrammer] = ["Doctor", "The programmer"].map((source) => why.getByText(`${source} gives this channel its value.`, { exact: true }));
  const programmer = (reason: string): Source => ({ source: "Programmer", reason, started: heldOn, by: "hand" });
  /** The last byte of the channel of `lamp` at its output. */
  const byteOf = (lamp: string) => {
    const [universe, address] = FULL_AT[lamp][0].split("/").map(Number);
    const { usb, strips } = lastFrames(rig);
    return universe === 1 ? usb[address - 1] : strips[(universe - 2) * 512 + address - 1];
  };
  /** While Doctor does not light the lamp, only the programmer has its channel. */
  const onlyProgrammer = async () => {
    const [channel, name] = FULL_AT[HELD];
    await pressChannel(page, channel);
    await expectSources(page, clock, name, [programmer(REASON.programmer.wins), HOME_BELOW]);
    await expect(noteOfProgrammer).toHaveCount(1);
    await expect(noteOfDoctor).toHaveCount(0);
    await expectMasters(page, [{ name: "Grand Master", percent: 100, values: [0, 0] }], async () => byteOf(HELD));
  };
  await onlyProgrammer();

  const person = personAt(rig);
  await person.doctor.open();
  await person.begin(NAMES["rig-lights"]);
  let started = await starting(clock, person.act);
  for (let at = 1; ; at++) {
    await clock.advance(SPAN_MS);
    const [lamp, ...others] = LAMPS.filter((name) => byteOf(name) === 255);
    expect(others, "Doctor lights 1 light").toEqual([]);
    const [channel, name] = FULL_AT[lamp];
    await pressChannel(page, channel);
    await expectSources(page, clock, name, [
      { source: "Doctor", reason: REASON.doctor.wins, started, by: "Doctor" },
      ...(lamp === HELD ? [programmer(REASON.doctor.loses)] : []),
      HOME_BELOW,
    ]);
    await expect(noteOfDoctor).toHaveCount(1);
    await expect(noteOfProgrammer).toHaveCount(0);
    await expectMasters(page, [{ name: "Grand Master", percent: 100, values: [255, 255] }], async () => byteOf(lamp));
    if (lamp === HELD) {
      // Release and a new value while Doctor lights the lamp: the time of the programmer starts at the new value.
      const doctorLine: Source = { source: "Doctor", reason: REASON.doctor.wins, started, by: "Doctor" };
      await (await barControls(page)).getByRole("button", { name: "Release", exact: true }).click();
      await expectSources(page, clock, name, [doctorLine, HOME_BELOW]);
      await clock.advance(SPAN_MS);
      await useLayout(page, "Programmer");
      await showFader(page, "Red");
      heldOn = await starting(clock, () => faderTo(programmerOf(page).getByRole("slider", { name: "Red", exact: true }), 100));
      await clock.advance(SPAN_MS);
      await expectSources(page, clock, name, [doctorLine, programmer(REASON.doctor.loses), HOME_BELOW]);
    }
    if (at === LAMPS.length) break;
    started = await starting(clock, async () => {
      await person.answer();
      await person.frames();
    });
    if (lamp === HELD) await onlyProgrammer();
  }
  await press(person.doctor.view, "End step");
  await person.frames();
  await onlyProgrammer();
});

test("Doctor gives each LED strip its colour, and the operator selects the picture with the order that he sees and moves the slider to the light that he sees: the strips get red, green, blue and white, then white at 30 percent, then no light, and the DMX USB Pro stays at rest", { tag: LIGHT }, async ({ rig }) => {
  const { clock, devices, frames } = rig;
  await openDesk(rig);
  await clock.advance(SPAN_MS);
  const from = frames().length;
  await clock.advance(SPAN_MS);
  const person = personAt(rig);
  await person.doctor.open();
  await person.begin(NAMES["strips-order"]);
  expect(await person.follow(), "1 press permits the light").toEqual(["Press Light 4 strips."]);
  await person.doctor.expectResult("Right");
  await clock.advance(SPAN_MS);
  const of = (name: string) => frames().slice(from).filter(({ device }) => device === name);
  const strips = changesIn(of(devices.strips.name), (channels) => [1, 2, 3, 4].map((line) => stripIn(channels, line)).map(({ colour, percent }) => `${colour} ${percent}`).join(", "));
  const all = (one: string) => [one, one, one, one].join(", ");
  expect(strips).toEqual([all("dark 0"), "Red 100, Green 100, Blue 100, White 100", all("White 30"), all("dark 0")]);
  expect(changesIn(of(devices.usb.name), (channels) => JSON.stringify(lit(channels)))).toEqual([JSON.stringify(AT_REST)]);
});

// RIG-VARIETY: the check of the strips takes each DDP output, 4 strips at a time, and only the lights with pixels.
// The garage rig with 7 strips: output 1 has the universes 2 to 6 now, with the 4 lines and line 5. Output 3 has the universes 7 and 8, with the lines 6 and 7.
// At 6/401 output 1 also has a PAR, a light with a colour and no pixels. `universes` has the universe of each of the lines 5, 6 and 7 in Patch.
const SEVEN_STRIPS: Array<{ name: string; extra?: object; universes?: number[]; wrong: number[] }> = [
  { name: "a good rig gives Right", wrong: [] },
  { name: "with the lines 1 and 4 the wrong way round in Patch, Wrong order names the 4 strips of their turn", extra: swapped("LED Matrix line 1", "LED Matrix line 4"), wrong: [1, 2, 3, 4] },
  { name: "with the lines 6 and 7 the wrong way round in Patch, Wrong order names these 2 strips of output 3", universes: [6, 8, 7], wrong: [6, 7] },
];
for (const { name, extra = {}, universes = [6, 7, 8], wrong } of SEVEN_STRIPS)
  test.describe(() => {
    test.use({ extra });
    test(`Doctor checks the strips of each DDP output, 4 at a time and only the lights with pixels: ${name}`, { tag: LIGHT }, async ({ rig, network }) => {
      const { clock, engine, devices, frames } = rig;
      await openDesk(rig);
      const second = await network.plug("Strip");
      for (const command of [
        { SetOutput: { output: 1, kind: { Ddp: { address: devices.strips.address, color: "Rgbw" } }, universes: { first: 2, count: 5 }, rate: "60" } },
        { SetOutput: { output: 3, kind: { Ddp: { address: second.address, color: "Rgbw" } }, universes: { first: 7, count: 2 }, rate: "60" } },
        ...universes.map((universe, at): Command => ({ PatchStrip: { name: `LED Matrix line ${at + 5}`, pixels: 80, color: "Rgbw", at: { universe, address: 1 } } })),
        { Patch: { name: "PAR", maker: "Cameo", model: "CLMPAR3", mode: "4 Channel", at: { universe: 6, address: 401 } } },
      ] satisfies Command[]) expect(await send(engine, command)).not.toHaveProperty("Refused");
      await clock.advance(SPAN_MS);
      const from = frames().length;
      // Where the strips hang, from the top to the bottom.
      const strips: Array<[device: string, line: number]> = [...[1, 2, 3, 4, 5].map((line): [string, number] => [devices.strips.name, line]), [second.name, 1], [second.name, 2]];
      const person = personAt({ ...rig, strips });
      await person.doctor.open();
      await person.begin(NAMES["strips-order"]);
      await person.follow();
      expect(person.shown, "the strips that give light at each question: the order and then the light of each turn").toEqual(["1 2 3 4", "1 2 3 4", "5", "5", "6 7", "6 7"]);
      await person.doctor.expectResult(wrong.length > 0 ? "Not right" : "Right");
      const order = person.doctor.result.getByRole("group", { name: "Wrong order", exact: true });
      for (const line of wrong.length > 0 ? strips.map((_, at) => at + 1) : []) {
        const named = expect(order, `Wrong order names line ${line}: ${wrong.includes(line)}`);
        await (wrong.includes(line) ? named : named.not).toContainText(`LED Matrix line ${line}`);
      }
      await clock.advance(SPAN_MS);
      const of = (name: string) => frames().slice(from).filter(({ device }) => device === name);
      expect(changesIn(of(devices.strips.name), (channels) => String(channels.slice(2448, 2452))), "the PAR has no pixels and gets no light").toEqual(["0,0,0,0"]);
      expect(changesIn(of(devices.usb.name), (channels) => JSON.stringify(lit(channels)))).toEqual([JSON.stringify(AT_REST)]);
      expect(strips.map(([device, line]) => stripIn(of(device).at(-1)!.channels, line).colour), "each strip is dark again").toEqual(strips.map(() => "dark"));
    });
  });

// RIG-VARIETY: a second DMX USB Pro on universe 6 with a second UV wash. Cue stack 1 lights both washes.
const SECOND = "DMX USB Pro 2";
const TWO_WASHES = {
  patch: [...garage.patch, { fixture: 10, name: "UV wash 2", mode: "Cameo / Thunderwash 600 UV / 4 Channel", at: { universe: 6, address: 27 }, first: 338 }],
  looks: stackOf(1, { ...cue(5, 1, 100), entries: [...cue(5, 1, 100).entries, ...cue(338, 1, 100).entries] }),
  execute: placesOf(1),
};
for (const silent of [undefined, SECOND])
  test.describe(() => {
    test.use({ extra: TWO_WASHES });
    test(`Doctor checks the cable of each DMX USB Pro, one after the other: ${silent ? `${silent} never answers after its return, and the result names it` : "2 good adapters give Right"}`, { tag: TAGS }, async ({ rig }) => {
      const { engine, adapters } = rig;
      const second = await plugWidget(adapters, "EN000002");
      await openDesk(rig);
      expect(await send(engine, { SetOutput: { output: 3, kind: { DmxUsbPro: { adapter: 2 } }, universes: { first: 6, count: 1 }, rate: "44" } })).toBe("Accepted");
      await afterEmitted(second.messages, "message", () => second.count(3), "the desk opens the second DMX USB Pro").toBeGreaterThan(0);
      const person = personAt({ ...rig, others: { [SECOND]: second } }, { plug: async (_, adapter) => (adapter === silent ? { usb: await plugWidget(adapters, "EN000002", { answers: false }), silent: true } : undefined) });
      const { view, does, result, expectResult } = person.doctor;
      await person.doctor.open();
      await person.begin(NAMES["adapter-cable"]);
      const steps = await person.follow();
      expect(steps.filter((step) => step.startsWith("Pull"))).toEqual(["DMX USB Pro", SECOND].map((adapter) => `Pull the USB cable of ${adapter} out of the Mac.`));
      if (silent) {
        await expect(does).toHaveText("Put the USB cable in again.");
        await press(view, "Nothing changed");
        await expect(view.getByText(`The desk did not see: ${silent}: connected.`)).toHaveCount(1);
        await press(view, /^End with Not right\b/);
        await expect(result.getByRole("group", { name: "Nothing changed", exact: true })).toContainText(/DMX USB Pro 2.* did not come back/);
      }
      await expectResult(silent ? "Not right" : "Right");
    });
  });

// RIG-VARIETY: a house light that the show excludes from Blackout is no part of the Blackout check.
test.describe(() => {
  test.use({ extra: { looks: ALL, execute: placesOf(2), patch: garage.patch.map((fixture) => (fixture.name === "UV wash" ? { ...fixture, options: { exclude_blackout: true } } : fixture)) } });
  test("Doctor does the Blackout check for each light but the one that the show excludes from Blackout: the picture does not have it, the result is Right with no word of it, and the desk then has seen each light", { tag: TAGS }, async ({ rig }) => {
    await openDesk(rig);
    const person = personAt(rig);
    const { view, question, result, expectResult } = person.doctor;
    await person.doctor.open();
    await person.answer();
    await person.begin(NAMES.blackout);
    await person.act();
    await person.act();
    await expect(question.locator("button[aria-pressed]")).toHaveText(LIGHTS.filter((light) => light !== "Haze" && light !== "UV wash"));
    await person.answer({});
    await person.follow();
    await expectResult("Right");
    await expect(result).not.toContainText("UV wash");
    await press(view, "Close");
    await expect(view.getByText(/You saw each light in Blackout\./)).toHaveCount(1);
  });
});

test.describe(() => {
  test.use({ extra: { looks: WASH_ONLY, execute: placesOf(1) } });
  test("Doctor offers no check that asks for taps, and Space is Blackout also during a question of Doctor: both outputs go dark while the key is down, and the light comes back after it", { tag: TAGS }, async ({ rig, spanOf }) => {
    const { page, clock } = rig;
    await openDesk(rig);
    const person = personAt(rig);
    const { view, does, question } = person.doctor;
    await person.doctor.open();
    await press(view, "All checks");
    await expect(view.getByRole("listitem").getByRole("button")).toHaveCount(Object.keys(NAMES).length);
    for (const name of Object.values(NAMES)) await expect(view.getByRole("listitem").getByRole("button", { name: new RegExp(`^${name}`) })).toHaveCount(1);
    await press(view, "Close");

    await person.begin(NAMES.blackout);
    await person.act();
    const lit = await spanOf(() => clock.advance(SPAN_MS));
    expect(valuesIn(lit)).toEqual({ usb: [UV_WASH], strips: [[]] });
    await expect(does).toHaveText("Press Blackout.");
    await page.keyboard.down("Space");
    await person.frames();
    await expect(question, "Doctor sees the Blackout of the key").toHaveAccessibleName("Press each light that still glows.");
    const dark = await spanOf(() => clock.advance(SPAN_MS));
    expect(valuesIn(dark), "Space holds Blackout").toEqual(DARK);
    await page.keyboard.up("Space");
    await person.frames();
    await expect(question, "the question stays").toHaveCount(1);
    const back = await spanOf(() => clock.advance(SPAN_MS));
    expect(valuesIn(back), "Space lets go").toEqual(valuesIn(lit));

    // The question is open before the key goes down.
    await page.keyboard.down("Space");
    await person.frames();
    const again = await spanOf(() => clock.advance(SPAN_MS));
    expect(valuesIn(again), "Space holds Blackout during the question").toEqual(DARK);
    await page.keyboard.up("Space");
    await person.frames();
    const last = await spanOf(() => clock.advance(SPAN_MS));
    expect(valuesIn(last)).toEqual(valuesIn(lit));
  });
});
