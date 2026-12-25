// The sounds click_120 and break_174 and the debug route that gives samples to the engine by engine time (BEAT-CLICK-TRACK, BEAT-BPM-RANGE).
// click_120 is a test sound of the crate `audio` (`crates/audio/tests/sounds/mod.rs`): 30 s at 30,000 samples a second, 1 channel, 120 beats a minute.
// A kick falls on each beat, a snare on each second beat, and hi-hats and a bass note come between the beats.
// break_174 is a test sound of the same crate with 174 beats a minute: a kick on beat 1 and between beat 2 and 3 of each bar, a snare on each second beat, and the same hi-hats.
// The crate makes the sounds in Rust. This file makes the same samples, and `clickTrack` and `breakBeat` check their SHA-256 against the reference file of the crate.
import { expect, type Page } from "@playwright/test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { framePeriod } from "./api";
import type { Clock } from "./engine";
import { openTempo, tempoControlsOf, useLayout } from "./layout";

/** The rate of the analysis in samples a second. */
const RATE = 30_000;
const SECONDS = 30;
const TAU = 2 * Math.PI;
/** The tempo of the sound is in its name. A click comes on each beat, from the sample 15,000 on (0.5 s). */
const BPM = 120;
const FIRST_CLICK_MS = 500;

/** The time between 2 clicks of the sound, in ms. */
export const CLICK_GAP_MS = 60_000 / BPM;

/** The engine time of the click `n` of the sound (the first click is 0), in ms, when the first sample of the sound is at the engine time `first`. */
export const clickAt = (first: number, n: number) => first + FIRST_CLICK_MS + n * CLICK_GAP_MS;

/** The reference file of the crate `audio` for the sound: its `pcm_sha256` is the SHA-256 of the bytes that the fork analysed. */
const REFERENCE = "crates/audio/reference/click_120.json";

/** The tempo of the sound break_174 in beats a minute. Its first beat is at 0.5 s too. */
const BREAK_BPM = 174;

/** The time between 2 beats of the sound break_174, in ms. */
const BREAK_GAP_MS = 60_000 / BREAK_BPM;

/** The engine time of the beat `n` of the sound break_174 (the first beat is 0), in ms, when the first sample of the sound is at the engine time `first`. */
export const breakBeatAt = (first: number, n: number) => first + FIRST_CLICK_MS + n * BREAK_GAP_MS;

/** The reference file of the crate `audio` for the sound break_174. */
const BREAK_REFERENCE = "crates/audio/reference/break_174.json";

/** The drums of a bar, as `Drums` of the crate: House has a kick on each beat and a bass note, Break has a kick on beat 1 and between beat 2 and 3. */
type Drums = "House" | "Break";

/** The sound while it is made, with `bpm` beats a minute and the drums `drums`. The beat `n` comes `late(n)` ms after its place in the tempo. Each voice adds its samples, and the noise has a fixed start, so the sound has no random part. */
function mix(bpm: number, drums: Drums, late: (n: number) => number = () => 0): Float64Array {
  const samples = new Float64Array(SECONDS * RATE);
  let state = 0x2545f491;
  const noise = () => {
    state = (state ^ (state << 13)) >>> 0;
    state = (state ^ (state >>> 17)) >>> 0;
    state = (state ^ (state << 5)) >>> 0;
    return (state / 0xffffffff) * 2 - 1;
  };
  const add = (at: number, length: number, voice: (t: number) => number) => {
    const end = Math.min(at + Math.trunc(length * RATE), samples.length);
    for (let index = at; index < end; index += 1) samples[index] += voice((index - at) / RATE);
  };
  const kick = (at: number) => add(at, 0.4, (t) => 0.8 * Math.sin(TAU * (50.0 * t + 70.0 * 0.03 * (1.0 - Math.exp(-t / 0.03)))) * Math.exp(-t / 0.12) + 0.3 * noise() * Math.exp(-t / 0.002));
  const snare = (at: number) => add(at, 0.25, (t) => 0.5 * noise() * Math.exp(-t / 0.06) + 0.3 * Math.sin(TAU * 185.0 * t) * Math.exp(-t / 0.04));
  const hat = (at: number, decay: number, level: number) => {
    let last = 0;
    add(at, 5.0 * decay, (t) => {
      const next = noise();
      const high = next - last;
      last = next;
      return level * high * Math.exp(-t / decay);
    });
  };
  const bass = (at: number, hz: number, length: number) =>
    add(at, length + 0.1, (t) => {
      const rise = Math.min(t / 0.005, 1.0);
      const fall = t > length ? Math.exp(-(t - length) / 0.03) : 1.0;
      const tone = Math.sin(TAU * hz * t) + 0.5 * Math.sin(TAU * 2.0 * hz * t) + 0.25 * Math.sin(TAU * 3.0 * hz * t);
      return 0.3 * rise * fall * tone;
    });
  const pad = (from: number, to: number) =>
    add(from, (to - from) / RATE, (t) => {
      let chord = 0;
      for (const hz of [220.0, 277.18, 329.63, 415.3]) chord += Math.sin(TAU * hz * t);
      return 0.03 * (1.0 + 0.3 * Math.sin(TAU * 0.25 * t)) * chord;
    });
  const bassHz = [55.0, 55.0, 65.41, 49.0];
  const beat = Math.trunc((60.0 / bpm) * RATE);
  const step = (60.0 / bpm) * RATE;
  const from = Math.trunc((FIRST_CLICK_MS / 1000) * RATE);
  for (let count = 0; from + Math.round(count * step) < samples.length; count += 1) {
    const at = from + Math.round(count * step + (late(count) / 1000) * RATE);
    const half = at + Math.trunc(beat / 2);
    const quarter = Math.trunc(beat / 4);
    if (drums === "House") {
      kick(at);
      if (count % 4 === 1 || count % 4 === 3) snare(at);
      bass(half, bassHz[Math.trunc(count / 4) % 4], (60.0 / bpm) * 0.4);
    } else {
      if (count % 4 === 0) kick(at);
      if (count % 4 === 1) kick(half);
      if (count % 4 === 1 || count % 4 === 3) snare(at);
    }
    hat(half, 0.06, 0.15);
    for (const part of [0, 1, 3]) hat(at + part * quarter, 0.015, 0.1);
  }
  pad(from, samples.length);
  return samples;
}

/** The samples of a sound as the bytes of the debug route: `f32`, the low byte first, with the largest sample at 0.89, as the crate scales them. */
function bytesOf(samples: Float64Array): Uint8Array<ArrayBuffer> {
  const largest = samples.reduce((most, sample) => Math.max(most, Math.abs(sample)), 0);
  const scale = 0.89 / largest;
  const bytes = new Uint8Array(samples.length * 4);
  const view = new DataView(bytes.buffer);
  samples.forEach((sample, at) => view.setFloat32(at * 4, sample * scale, true));
  return bytes;
}

let made: Uint8Array<ArrayBuffer> | undefined;

/** The samples of click_120 as the bytes of the debug route: `f32`, the low byte first. It checks that they are the samples of the crate `audio`. */
export function clickTrack(): Uint8Array<ArrayBuffer> {
  if (made !== undefined) return made;
  const bytes = bytesOf(mix(BPM, "House"));
  const { pcm_sha256 } = JSON.parse(readFileSync(REFERENCE, "utf8")) as { pcm_sha256: string };
  expect(createHash("sha256").update(bytes).digest("hex"), `the samples are the sound click_120 of ${REFERENCE}`).toBe(pcm_sha256);
  made = bytes;
  return bytes;
}

/** The beats of the sound of `unevenClicks` that do not come in time: from the first one to the last one, each one early or late by so many ms. */
export const UNEVEN = { from: 24, to: 39, by: 60 };

/** The samples of click_120 as the bytes of the debug route, but each beat of `UNEVEN` comes early or late, one after the other. The tempo stays 120 beats a minute. */
export const unevenClicks = (): Uint8Array<ArrayBuffer> => bytesOf(mix(BPM, "House", (n) => (n < UNEVEN.from || n > UNEVEN.to ? 0 : n % 2 === 0 ? UNEVEN.by : -UNEVEN.by)));

let breakMade: Uint8Array<ArrayBuffer> | undefined;

/** The samples of break_174 as the bytes of the debug route: `f32`, the low byte first. It checks that they are the samples of the crate `audio`. */
export function breakBeat(): Uint8Array<ArrayBuffer> {
  if (breakMade !== undefined) return breakMade;
  const bytes = bytesOf(mix(BREAK_BPM, "Break"));
  const { pcm_sha256 } = JSON.parse(readFileSync(BREAK_REFERENCE, "utf8")) as { pcm_sha256: string };
  expect(createHash("sha256").update(bytes).digest("hex"), `the samples are the sound break_174 of ${BREAK_REFERENCE}`).toBe(pcm_sha256);
  breakMade = bytes;
  return bytes;
}

/**
 * Sets the audio inputs that the engine finds: `POST /test/inputs`, a debug route of virtual time that stands in for the devices of the system (AUDIO-INPUT-DEVICE).
 * The body is the JSON list of their names. The route runs no engine frame, so the test runs the next one: the desk shows the devices after it.
 */
export async function listInputs(engine: string, clock: Clock, names: string[]) {
  const reply = await fetch(`http://${engine}/test/inputs`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(names) });
  const answer = await reply.text();
  expect(reply.status, `the debug route takes the names of the audio inputs ${names.join(", ")}: ${answer}`).toBe(200);
  await clock.advance(await framePeriod(engine));
}

/** The operator selects the audio input `name` in the controls of the tempo. */
export async function pickInput(page: Page, name: string) {
  await useLayout(page, "Show");
  await openTempo(page);
  const list = tempoControlsOf(page).getByRole("combobox", { name: /^Audio input\b/ });
  await list.click();
  await tempoControlsOf(page).getByRole("option", { name, exact: true }).click();
  await expect(list).toHaveAccessibleName(`Audio input ${name}`);
}

/**
 * Gives the engine the samples `bytes` of a sound as the audio input gives them: `POST /test/samples?time=<ms>`, a debug route of virtual time, beside `POST /test/beats`.
 * The body is the bytes of `f32` samples, the low byte first, 1 channel, 30,000 samples a second. `time` is the engine time in ms of the first sample, and it can have a fraction.
 * The route runs no engine frame. Before each engine frame, of an advance or of a command, the engine reads the samples of the sound up to the engine time of that frame.
 * With `input`, the sound comes from the device at that place in the list of `listInputs`, from 1: the engine hears it only while the operator has that device selected and the device is in the list.
 */
export async function giveSamples(engine: string, bytes: Uint8Array<ArrayBuffer>, time: number, input?: number) {
  const from = input === undefined ? "" : `&input=${input}`;
  const reply = await fetch(`http://${engine}/test/samples?time=${time}${from}`, { method: "POST", headers: { "content-type": "application/octet-stream" }, body: bytes });
  const answer = await reply.text();
  expect(reply.status, `the debug route takes the samples of a sound at the engine time ${time}: ${answer}`).toBe(200);
}

/** The samples of a block of the analysis, and its time in ms. The analysis gives its values after each block. */
const BLOCK = 500;
export const BLOCK_MS = (BLOCK * 1000) / RATE;

/** The loudness of each block of the sound `bytes`, from 0 to 1: the root mean square of its samples, as the analysis calculates it. */
export function loudnessOf(bytes: Uint8Array<ArrayBuffer>): number[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return Array.from({ length: bytes.length / 4 / BLOCK }, (_, block) => {
    const squares = Array.from({ length: BLOCK }, (_, at) => view.getFloat32(4 * (block * BLOCK + at), true) ** 2);
    return Math.fround(Math.sqrt(squares.reduce((sum, square) => sum + square, 0) / BLOCK));
  });
}
