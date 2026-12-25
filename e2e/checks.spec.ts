import type { FullConfig, TestCase, TestResult } from "@playwright/test/reporter";
import { readFileSync } from "node:fs";
import { expectFade, expectNoDroppedFrames, expectPeaksOnBeats, expectValue, seconds, type Checked, type Failure, type Recording, type Rig } from "./checks";
import { expect, test } from "./engine";
import type { Frame } from "./frames";
import TestReport from "./report";
import { connect, framePeriod, send } from "./api";
import { plugWidget } from "./widget";

// CHECK-RULES (DESIGN 3.3): the checks over time find 5 faults in frame lists of the garage rig (Q58). Each failure has its time, fixture, channel,
// DMX address, output, and the values "got" and "want". The same frame list with no fault gives no failure. A list with no frame fails with "no frame".
// Output 1 sends universes 1 to 5 to a DDP device at 60 frames a second. Output 2 sends universe 3 to a DMX USB Pro at 44 frames a second.
const DDP = { output: 1, device: "ddp 127.0.0.1:50123", first: 1, count: 5, rate: 60 };
const USB_PRO = { output: 2, device: "usb-pro EN000001", first: 3, count: 1, rate: 44 };
type Output = typeof DDP;

/** The time of frame `k` of `output`, from frame 0 at 0 ms. */
const at = (k: number, output: Output = DDP): number => (k * 1000) / output.rate;

/** The rig from the time `t` on: the Mover at address `mover` of universe 1, with 2 of its channels, and the first 2 cells of LED Matrix line 2 on universe 3. */
const rigAt = (t: number, mover: number): Rig => ({
  t,
  fixtures: [
    { name: "Mover", channels: [{ name: "Spot: Dimmer", universe: 1, address: mover + 5 }, { name: "Wash: Dimmer", universe: 1, address: mover + 13 }] },
    { name: "LED Matrix line 2", channels: [1, 5].flatMap((first) => ["Red", "Green", "Blue", "White"].map((name, part) => ({ name, universe: 3, address: first + part }))) },
  ],
  outputs: [DDP, USB_PRO],
});

/** Each frame of `output` from 0 ms to `until`. `values(t)` gives each DMX channel, as "universe/address", that is not 0 at the time `t`. */
function framesOf(output: Output, until: number, values: (t: number) => Record<string, number>): Frame[] {
  return Array.from({ length: Math.floor((until * output.rate) / 1000) + 1 }, (_, k) => {
    const channels: number[] = Array(output.count * 512).fill(0);
    for (const [channel, value] of Object.entries(values(at(k, output)))) {
      const [universe, address] = channel.split("/").map(Number);
      if (universe >= output.first && universe < output.first + output.count) channels[(universe - output.first) * 512 + address - 1] = value;
    }
    return { device: output.device, n: k + 1, ...(output === DDP ? { seq: (k % 15) + 1 } : {}), received: at(k, output), t: at(k, output), channels };
  });
}

/** The Spot: Dimmer of the Mover fades from 0 at 5 ms to 255 at 105 ms. */
const fade = (t: number): number => Math.round(255 * Math.min(1, Math.max(0, (t - 5) / 100)));

/** The beats of the light that `flash` makes, at 120 beats a minute, and the end of the last one. */
const BEATS = [0, 500, 1000, 1500, 2000];

/** The Spot: Dimmer of the Mover goes to 255 on each beat, and to 0 in the 200 ms after it. The third beat comes `late` ms late. */
const flash = (t: number, late: number): number => Math.max(...BEATS.map((beat, n) => t - beat - (n === 2 ? late : 0)).map((since) => (since < 0 ? 0 : Math.round(255 * Math.max(0, 1 - since / 200)))));

const mover = (address: string, output: number, t: number, got: number | string, want: number | string): Failure => ({ t, fixture: "Mover", channel: "Spot: Dimmer", address, output, got, want });

type Fault = { fault: string; rigs: Rig[]; frames: (faulty: boolean) => Frame[]; check: (recording: Recording) => Checked; failures: Failure[] };

const FAULTS: Fault[] = [
  {
    // The test moves the Mover from 1/1 to 1/101 at 0.5 s, so its Spot: Dimmer at full is at 1/6, then at 1/106. The fault sends it to 1/107.
    fault: "an address off by one",
    rigs: [rigAt(0, 1), rigAt(500, 101)],
    frames: (faulty) => framesOf(DDP, 1000, (t) => ({ [t < 500 ? "1/6" : faulty ? "1/107" : "1/106"]: 255 })),
    check: (recording) => expectValue(recording, { fixture: "Mover", channel: "Spot: Dimmer", from: 500, to: 1000, value: 255 }),
    failures: Array.from({ length: 31 }, (_, k) => mover("1/106", 1, at(30 + k), 0, 255)),
  },
  {
    // The Grand Master is at 128 and the Red of LED Matrix line 2 at full: 128 at 3/1 and 3/5. The fault scales it to 127 at the DMX USB Pro only.
    fault: "a wrong Grand Master scale",
    rigs: [rigAt(0, 1)],
    frames: (faulty) => [...framesOf(DDP, 100, () => ({ "3/1": 128, "3/5": 128 })), ...framesOf(USB_PRO, 100, () => ({ "3/1": faulty ? 127 : 128, "3/5": faulty ? 127 : 128 }))],
    check: (recording) => expectValue(recording, { fixture: "LED Matrix line 2", channel: "Red", from: 0, to: 100, value: 128 }),
    failures: [0, 1, 2, 3, 4].flatMap((k) => ["3/1", "3/5"].map((address) => ({ t: at(k, USB_PRO), fixture: "LED Matrix line 2", channel: "Red", address, output: 2, got: 127, want: 128 }))),
  },
  {
    // The DDP device does not get frame 31 at 0.5 s: its sequence number goes from 15 to 2.
    fault: "a lost frame",
    rigs: [rigAt(0, 1)],
    frames: (faulty) => framesOf(DDP, 1000, () => ({ "1/6": 255 })).filter((frame) => !faulty || frame.n !== 31),
    check: (recording) => expectNoDroppedFrames(recording, { fixture: "Mover", channel: "Spot: Dimmer", from: 0, to: 1000 }),
    failures: [mover("1/6", 1, 500, "no frame", "a frame")],
  },
  {
    // The fault starts the fade 3 frames late, at 55 ms. With a tolerance of 1 frame and 1 in value, the frames from 33 ms to 133 ms fail.
    fault: "a late fade",
    rigs: [rigAt(0, 1)],
    frames: (faulty) => framesOf(DDP, 200, (t) => ({ "1/6": fade(t - (faulty ? 50 : 0)) })),
    check: (recording) => expectFade(recording, { fixture: "Mover", channel: "Spot: Dimmer", from: 5, to: 105, start: 0, end: 255, tolerance: { frames: 1, value: 1 } }),
    failures: [
      [2, 0, "28 to 116"],
      [3, 0, "71 to 159"],
      [4, 30, "113 to 201"],
      [5, 72, "156 to 244"],
      [6, 115, "198 to 255"],
      [7, 157, "241 to 255"],
      [8, 200, "254 to 255"],
    ].map(([k, got, want]) => mover("1/6", 1, at(Number(k)), got, want)),
  },
  {
    // The third beat is at 1 s. The fault makes its light 3 frames late.
    fault: "a late beat",
    rigs: [rigAt(0, 1)],
    frames: (faulty) => framesOf(DDP, 2000, (t) => ({ "1/6": flash(t, faulty ? 50 : 0) })),
    check: (recording) => expectPeaksOnBeats(recording, { fixture: "Mover", channel: "Spot: Dimmer", beats: BEATS, late: 35 }),
    failures: [mover("1/6", 1, at(63), "a peak 50.0 ms after the beat", "a peak at most 35 ms after the beat")],
  },
];

/** The failures with their time in microseconds, so that 2 ways to calculate a time agree. */
const inMicroseconds = (failures: Failure[]): Failure[] => failures.map((failure) => ({ ...failure, t: Math.round(failure.t * 1000) }));

for (const { fault, rigs, frames, check, failures } of FAULTS) {
  test(`the checks find ${fault} at its time, fixture and channel, and the report has a mark at each failure`, { tag: ["@CHECK-RULES"] }, async ({}, testInfo) => {
    expect(check({ frames: frames(false), rigs }).failures).toEqual([]);
    const none = check({ frames: [], rigs }).failures;
    expect(none.length).toBeGreaterThan(0);
    expect(new Set(none.map(({ got, want }) => `got ${got}, want ${want}`))).toEqual(new Set(["got no frame, want a frame"]));
    const checked = check({ frames: frames(true), rigs });
    expect(inMicroseconds(checked.failures)).toEqual(inMicroseconds(failures));

    // The report of a test with this check has a timeline for the fixture, with one mark for each failure, in the order of their time.
    const report = new TestReport({ outputFolder: "reports" });
    report.onBegin({ configFile: testInfo.outputPath("playwright.config.ts") } as FullConfig);
    const ran = { titlePath: () => ["", "checks.spec.ts", fault], location: { file: "checks.spec.ts", line: 1 } } as unknown as TestCase;
    const result = { status: "failed", startTime: new Date(), steps: [], attachments: [{ name: "checks", contentType: "application/json", body: Buffer.from(JSON.stringify([checked])) }] } as unknown as TestResult;
    report.onTestEnd(ran, result);
    report.onEnd();
    const page = readFileSync(testInfo.outputPath("reports", "latest", "index.html"), "utf8");
    const timeline = new RegExp(`<svg [^>]*aria-label="Timeline of ${checked.fixture}".*?</svg>`).exec(page)?.[0] ?? "";
    const marks = [...timeline.matchAll(/<line class="failure" x1="([\d.]+)"[^>]*><title>(.*?)<\/title>/g)];
    expect(marks.map(([, , title]) => title)).toEqual(
      checked.failures.map(({ t, channel, address, output, got, want }) => `${seconds(t)}: ${channel} at ${address}, output ${output}: got ${got}, want ${want}`),
    );
    // Each mark is inside the timeline, which goes from x 10 to x 590.
    expect(marks.filter(([, x]) => Number(x) < 10 || Number(x) > 590).map(([, , title]) => title)).toEqual([]);
  });
}

test("the engine of the garage rig gives each mark its patch and its outputs: move the Mover from 1/1 to 1/101, and the check reads its Spot: Dimmer at 1/6, then at 1/106", { tag: ["@CHECK-RULES"] }, async ({ engine, adapters, network, clock, recording, check }) => {
  const [device, widget] = [await network.plug("Strip"), await plugWidget(adapters, "EN000001")];
  // The commands go on one connection that stays open.
  const desk = await connect(engine);
  try {
    expect(await send(desk, { SetOutput: { output: 1, kind: { Ddp: { address: device.address, color: "Rgb" } }, universes: { first: 1, count: 5 }, rate: "60" } })).toBe("Accepted");
    expect(await send(desk, { SetOutput: { output: 2, kind: { DmxUsbPro: { adapter: 1 } }, universes: { first: 3, count: 1 }, rate: "44" } })).toBe("Accepted");
    expect(await send(desk, { SetIntensity: { target: { Fixture: { fixture: 1 } }, intensity: 65535 } })).toHaveProperty("Grabbed");
    await clock.advance(await framePeriod(engine));
    await recording.mark();
    await clock.advance(await framePeriod(engine));
    expect(await send(desk, { Move: { fixture: 1, at: { universe: 1, address: 101 } } })).toBe("Accepted");
    await recording.mark();
    await clock.advance(await framePeriod(engine));

    const { rigs } = recording.read();
    const outputs = [
      { output: 1, device: device.name, first: 1, count: 5, rate: 60 },
      { output: 2, device: widget.name, first: 3, count: 1, rate: 44 },
    ];
    const named = (rig: Rig, fixture: string, channel: string) => rig.fixtures.find(({ name }) => name === fixture)?.channels.filter(({ name }) => name === channel);
    expect(rigs.map((rig) => ({ outputs: rig.outputs, fixtures: rig.fixtures.map(({ name }) => name), dimmer: named(rig, "Mover", "Spot: Dimmer"), red: named(rig, "LED Matrix line 2", "Red") }))).toEqual(
      [1, 101].map((mover) => ({
        outputs,
        fixtures: ["Mover", "Haze", "UV wash", "Ball", "Strobe", "LED Matrix line 1", "LED Matrix line 2", "LED Matrix line 3", "LED Matrix line 4"],
        dimmer: [{ name: "Spot: Dimmer", universe: 1, address: mover + 5 }],
        red: Array.from({ length: 80 }, (_, cell) => ({ name: "Red", universe: 3, address: 1 + cell * 4 })),
      })),
    );
    expect(rigs[0].t).toBeLessThan(rigs[1].t);

    // The Spot: Dimmer of the Mover stays at full: at 1/6 until just before the engine frame of the Move, and at 1/106 from that frame on.
    check(expectValue(recording.read(), { fixture: "Mover", channel: "Spot: Dimmer", from: rigs[0].t, to: rigs[1].t - 0.001, value: 255 }));
    check(expectValue(recording.read(), { fixture: "Mover", channel: "Spot: Dimmer", from: rigs[1].t, to: rigs[1].t + 100, value: 255 }));
  } finally {
    desk.close();
    await widget.unplug();
  }
});
