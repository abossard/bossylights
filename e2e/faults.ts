// The planted faults of the checks of Doctor (DOCTOR): one row for each line `breaks` of a check in `doctor/`.
// Each fault is a real one of the show file, the engine or a fake device, or a lamp that the person sees and the desk does not.
import { readFileSync } from "node:fs";
import { lateBy } from "./api";
import { CLICK_GAP_MS, clickTrack, giveSamples, listInputs } from "./click-track";
import { stack, toggle } from "./cue-stacks";
import { ALL, cue, placesOf, stackOf, USB_GONE, USB_SERIAL } from "./devices";
import { expect, GARAGE } from "./engine";
import { useLayout } from "./layout";
import type { Rig, Trouble } from "./person";
import { afterFrames, afterPicture } from "./settled";
import { plugWidget } from "./widget";

export type Fault = Trouble & {
  /** The file of the check without its ending, and its name in Doctor. */
  check: "tonight" | "blackout" | "adapter-cable" | "press-to-output" | "evening" | "rig-lights" | "strips-order" | "real-sound";
  /** The rules that find it, each with its text in the result. A step whose return never came has the name `never`. */
  finds: Record<string, RegExp>;
  /** What the show file has beside the garage rig. */
  extra?: object;
  /** Doctor lights the lights in this check, or the operator starts a cue stack in it: before it no cue stack plays and the programmer is empty. */
  dark?: true;
  /** What the operator does before the check. */
  ready?: (rig: Rig) => Promise<unknown>;
  /** The operator repairs what the fault changed in the show. */
  mend?: (rig: Rig) => Promise<unknown>;
  /** The normal work in which the fault comes. The desk decides this check alone, with no step and no question. */
  work?: (rig: Rig) => Promise<unknown>;
  /** What the operator can press at the first rule of `finds`, the word of the result after it, and the line of his own limit. */
  then?: { press: RegExp; result: "Right" | "Good enough"; limit?: RegExp };
};

/** Longer than the 2 s of the limit `back-in`. */
const SLOW_MS = 3000;
/** Longer than 2 frame periods, so that the other output misses frames, for this time. */
const LATE_MS = 50;
const LATE_FOR_MS = 2000;

/** Longer than the records of the engine: nobody asks in this time, so the oldest records go. */
const UNREAD_MS = 120_000;
/** Long enough for some frames of each output. */
const AFTER_PRESS_MS = 60;
/** The time between 2 frames of each output (`devices.ts`). */
const [USB_PERIOD, STRIPS_PERIOD] = [1000 / 44, 1000 / 60];

/**
 * The operator presses the button of Cue stack 1 one time for each entry of `late`. The cue stack has the same state before and after an even number of presses.
 * Each press comes at the same part of the frame periods: the DMX USB Pro has it after 5 to 13 ms, and the strips a short time later.
 * At `true` the frame of the DMX USB Pro is in time, and then the engine wakes late, so the next frame of the strips comes 50 ms too late.
 */
export async function pressWash({ page, engine, clock, devices, frames }: Rig, late: boolean[]) {
  /** The time from `at` to the next frame of the device `name`. */
  const due = (name: string, period: number, at: number) => {
    const last = frames().filter(({ device }) => device === name).at(-1)!.t!;
    return period - ((at - last) % period);
  };
  await useLayout(page, "Show");
  for (const isLate of late) {
    const now = await clock.now();
    const nextOf = (at: number) => ({ usb: due(devices.usb.name, USB_PERIOD, at), strips: due(devices.strips.name, STRIPS_PERIOD, at) });
    const wait = Array.from({ length: 500 }, (_, ms) => ms + 1).find((ms) => {
      const { usb, strips } = nextOf(now + ms);
      return usb >= 5 && usb < 13 && strips >= 8 && strips > usb + 2;
    });
    if (wait === undefined) throw new Error("the 2 outputs have no such part of their frame periods");
    await clock.advance(wait);
    const { usb, strips } = nextOf(now + wait);
    const [button, usbFrames] = [stack(page, 1), () => frames().filter(({ device }) => device === devices.usb.name).length];
    const [before, isOn] = [usbFrames(), (await button.getAttribute("aria-pressed")) === "true"];
    // In virtual time each command runs the next engine frame at once: the push of the button runs the frame of the DMX USB Pro, and its release can run the frame of the strips.
    await button.hover();
    await page.mouse.down();
    await expect(button).toHaveAttribute("aria-pressed", String(!isOn));
    await afterFrames(frames.log, usbFrames, "the DMX USB Pro has the press in time").toBe(before + 1);
    if (isLate) await lateBy(engine, LATE_MS);
    await page.mouse.up();
    await clock.advance(Math.ceil(strips - usb) + LATE_MS);
    if (isLate) await lateBy(engine, 0);
    await clock.advance(AFTER_PRESS_MS);
  }
}
/** `count` presses, of which the last `late` come late to the strips. */
export const pressesWith = (count: number, late: number) => Array.from({ length: count }, (_, at) => at >= count - late);

const garage = JSON.parse(readFileSync(GARAGE, "utf8")) as { patch: Array<{ name: string; at: { universe: number; address: number } }> };

/** The show has the addresses of 2 LED strips the wrong way round. */
const swapped = (one: string, two: string) => {
  const at = (name: string) => garage.patch.find((fixture) => fixture.name === name)!.at;
  return { patch: garage.patch.map((fixture) => (fixture.name === one ? { ...fixture, at: at(two) } : fixture.name === two ? { ...fixture, at: at(one) } : fixture)) };
};

/** The audio input of the desk. */
const BLACKHOLE = "BlackHole";
/** The desk hears BlackHole, and Cue stack 2 follows its beat: the UV wash is on for the first half of each beat. The tempo is 90 until the desk hears the sound. */
export const SOUND = {
  tempo: 90,
  tempo_source: "Audio",
  audio_input: BLACKHOLE,
  looks: stackOf(2, cue(5, 1, 100, 0.5), cue(5, 1, 0, 0.5)),
  time_units: [{ look: 2, unit: "Beats" }],
  execute: placesOf(2).map((place) => ({ ...place, start: "Beat" })),
};
/** The time until the desk has the tempo of the sound. */
const LISTEN_MS = 8000;
/** The song plays in the room, with a beat at each whole count of beats of the engine time. The desk hears it `late` ms after the room. */
export async function playSong({ engine, clock }: Rig, late = 0) {
  await listInputs(engine, clock, [BLACKHOLE]);
  await giveSamples(engine, clickTrack(), Math.ceil(((await clock.now()) + 1) / CLICK_GAP_MS) * CLICK_GAP_MS + late, 1);
  await clock.advance(LISTEN_MS);
}

export const FAULTS: Record<string, Fault> = {
  "controller-missing": {
    check: "tonight",
    needs: true,
    finds: { Needed: /APC mini mk2.* is necessary tonight, and it is not there/ },
  },
  "fixture-not-in-blackout": {
    check: "blackout",
    // Each light is on before Blackout: a light that Doctor did not see gives Not known, also after Good enough.
    extra: { looks: ALL, execute: placesOf(2), patch: garage.patch.map((fixture) => (fixture.name === "UV wash" ? { ...fixture, options: { exclude_blackout: true } } : fixture)) },
    ready: ({ page }) => toggle(page, 2, true),
    finds: { "Not zero": /UV wash.* still gets light from the desk/ },
    // The operator can exclude a light on purpose.
    then: { press: /^Good enough\b/, result: "Good enough" },
  },
  "light-ignores-zero": {
    check: "blackout",
    extra: { looks: ALL, execute: placesOf(2) },
    ready: ({ page }) => toggle(page, 2, true),
    lamp: (light, glows) => glows || light === "UV wash",
    finds: { Glows: /UV wash.* still glows, and the desk sends 0\. Look at its mode\./ },
    then: { press: /^Good enough\b/, result: "Good enough" },
  },
  "light-stays-dark": {
    check: "blackout",
    // A cue stack that ends in Blackout: its light does not come back.
    before: { step: /^Press Blackout again\.$/, act: ({ page }) => toggle(page, 1, false) },
    mend: ({ page }) => toggle(page, 1, true),
    finds: { "Not back": /UV wash.* did not come back to its level/ },
  },
  "adapter-silent": {
    check: "adapter-cable",
    plug: async ({ adapters }) => ({ usb: await plugWidget(adapters, USB_SERIAL, { answers: false }), silent: true }),
    finds: { never: /DMX USB Pro.* did not come back/ },
  },
  "adapter-slow": {
    check: "adapter-cable",
    plug: async ({ adapters, engine, clock }) => {
      const usb = await plugWidget(adapters, USB_SERIAL, { answers: false });
      await afterPicture(engine, (picture) => picture.adapters, "the desk finds the adapter").toBe(1);
      await clock.advance(SLOW_MS, usb.name);
      await usb.answer();
      return { usb, silent: false };
    },
    finds: { "Late back": /DMX USB Pro.* came back late/ },
    then: { press: /^Allow \d/, result: "Right", limit: /^allow back-in /m },
  },
  "light-goes-dark": {
    check: "adapter-cable",
    lamp: (light, glows, cut) => glows && !(cut && light === "UV wash"),
    finds: { "Not kept": /DMX USB Pro.* the lights did not keep their light/, "Wrong after": /UV wash.* is wrong after the return/ },
  },
  "other-output-stops": {
    check: "adapter-cable",
    before: {
      step: /^Put the USB cable in again\.$/,
      act: async ({ engine, clock }) => {
        await lateBy(engine, LATE_MS);
        await clock.advance(LATE_FOR_MS, USB_GONE);
        await lateBy(engine, 0);
      },
    },
    finds: { "Other output stops": /misses frames while the cable is out/ },
  },
  "strips-late-sometimes": {
    check: "press-to-output",
    work: (rig) => pressWash(rig, pressesWith(10, 2)),
    finds: { Apart: /DDP to .* came later than the other output\b.*\b2 of 10\b/, Slower: /DDP to .* came later than usual\b.*\b2 of 10\b/ },
    then: { press: /^Allow 2 of 10$/, result: "Right", limit: /^allow late-presses 2 /m },
  },
  "computer-busy": {
    check: "evening",
    work: async ({ engine, clock }) => {
      await lateBy(engine, LATE_MS);
      await clock.advance(LATE_FOR_MS);
      await lateBy(engine, 0);
    },
    finds: { "Computer late": /the computer was late in this show/, "Frames missed": /missed frames in this show/ },
  },
  "records-full": {
    check: "evening",
    work: ({ clock }) => clock.advance(UNREAD_MS),
    finds: { "Records lost": /the desk does not know a part of this show/ },
  },
  "light-at-other-address": {
    check: "rig-lights",
    dark: true,
    extra: swapped("LED Matrix line 1", "LED Matrix line 2"),
    finds: { "Other light": /LED Matrix line 1.* is not the light that went on/ },
  },
  "strips-changed-places": {
    check: "strips-order",
    dark: true,
    extra: swapped("LED Matrix line 1", "LED Matrix line 4"),
    finds: { "Wrong order": /the strips do not have the order of Patch/ },
  },
  "strips-too-bright": {
    check: "strips-order",
    dark: true,
    bright: (percent) => percent + 15,
    finds: { "Not as bright": /the strips are not as bright as the desk sends/ },
    then: { press: /^Allow \d/, result: "Right", limit: /^allow dim /m },
  },
  "sound-late": {
    check: "real-sound",
    dark: true,
    extra: SOUND,
    // Longer than the 60 ms of the limit `off-beat`, and shorter than the half of a beat.
    ready: (rig) => playSong(rig, 150),
    mend: ({ page }) => toggle(page, 2, false),
    finds: { "Off the beat": /the light is not on the beat of the music/ },
  },
};
