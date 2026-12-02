// Calculations for `npm run hardware:*` (#505, plans/505.md): the checks for the first day with hardware.
// No network, no clock, no files. hardware-run.mjs talks to the one running engine and asks these what to do.

/** The only adapter the engine opens (`crates/outputs/src/dmx_usb_pro.rs`, VENDOR, PRODUCT, NAME). */
export const USB_ID = '0403:6001 "DMX USB PRO"';

/** What each command does, what to connect, and what the owner must see. */
export const HELP = {
  adapter: `npm run hardware:adapter

Asks the running engine for the ENTTEC DMX USB Pro on output 1.
Connect: the adapter on USB, no DMX cable.
You see:
  Adapter found.
    USB id    ${USB_ID}: the engine opens only this id
    Output 1  Running, universe 1
    Widget    answered: it sends 40 DMX frames a second
40 is the widget's default rate. The port and the firmware are not shown yet (#513).`,
  "dmx-out": `npm run hardware:dmx-out [-- --seconds 10]

Sends each channel of the universe of output 1 at 0 for the given seconds.
Connect: the adapter, no light.
You see: the DMX light on the adapter blinks. At the end:
    440 frames accepted, 0 dropped, 0 failed in 10 s
About 44 frames a second. "Accepted": the engine gave the frame to the adapter.
The widget sends no answer for a frame.`,
};

/** How the owner starts the engine with the fixture library of the repository. */
export const START = "npm run engine -- --fixtures fixtures/qlcplus";

/** What the owner reads when nothing answers at `address`. */
export const noEngine = (address) => `No engine at ${address}. Start it: ${START}`;

/** Why a check cannot start from the first picture: `seen` is what the wait for it ended with. Else null. */
export function startStep(seen) {
  if (seen === "closed") return "The engine is gone";
  if (seen === "guard") return "The engine sent no picture";
  return null;
}

/** Output 1 as the checks set it when there is none: adapter 1, universe 1, the default rate. */
export const SET_OUTPUT = {
  SetOutput: { output: 1, kind: { DmxUsbPro: { adapter: 1 } }, universes: { first: 1, count: 1 }, rate: null },
};

/** Output 1 of the picture's `project` for a check: refused, used as it is, or set first. */
export function outputPlan(project) {
  const output = project.outputs[0] ?? null;
  if (output === null) return { universe: 1, set: SET_OUTPUT };
  if (output.Kind?.kind.DmxUsbPro?.adapter === 1) return { universe: output.Kind.universes.first, set: null };
  return { refusal: `Output 1 is used by ${outputName(output)}. This check needs output 1 free, or on DMX USB Pro adapter 1` };
}

function outputName(output) {
  const kind = output.Kind?.kind;
  if (kind?.Ddp) return `DDP to ${kind.Ddp.address}`;
  if (kind?.DmxUsbPro) return `DMX USB Pro adapter ${kind.DmxUsbPro.adapter}`;
  return "a device attached by hand";
}

/** Why the `reply` to `SetOutput` stops the check, or null when the engine took it. */
export function setReply(reply) {
  if (reply === "Accepted") return null;
  if (reply === "Closed") return "The engine is gone";
  return `The engine refused output 1: ${JSON.stringify(reply.Refused?.reason ?? reply)}`;
}

/** While a check waits for output 1: "ok" when it runs, "wait", or a refusal. `status` is null with no output. */
export function waitStep(status) {
  if (status === "Running") return "ok";
  if (status?.Reconnecting) {
    return { refusal: `The adapter is lost (${status.Reconnecting.failures} failed sends). Check the USB cable` };
  }
  return "wait";
}

/**
 * What the owner reads when the wait ends and output 1 is still `status`, with `counters` since it was set. A widget
 * that does not answer label 3 leaves the status at NotFound: the adapter drops each frame until it answers.
 */
export function notRunning(status, counters) {
  if (status === "Connecting" || counters?.dropped > 0) {
    return "A device is there, but the widget gives no answer. Unplug the adapter and plug it in again";
  }
  return `The engine finds no USB device ${USB_ID}. Check the USB cable`;
}

/**
 * The widget's answer to label 3, from the health row of output 1: `answered` once the engine read the widget's
 * settings (source `AdapterRead`), and the text for the owner. The span of `AdapterFrame` is one frame of the widget.
 */
export function widget(row) {
  const frame = row?.after_handoff.find((part) => part.stage === "AdapterFrame")?.span.Computed;
  if (frame?.source === "AdapterRead") {
    return { answered: true, text: `answered: it sends ${Math.round(1e6 / frame.high_us)} DMX frames a second` };
  }
  if (frame?.source === "AdapterReadAsFastAsItCan") {
    return { answered: true, text: "answered: it sends DMX frames as fast as it can" };
  }
  return { answered: false, text: "did not give its settings" };
}

/** The report of `hardware:adapter`. */
export function adapterReport(universe, answer) {
  return [
    "Adapter found.",
    `  USB id    ${USB_ID}: the engine opens only this id`,
    `  Output 1  Running, universe ${universe}`,
    `  Widget    ${answer}`,
  ].join("\n");
}

const SLOTS = 512;

/** Why `universe` is not empty in the `picture`, or null: a patched fixture on it, or a raw level above 0. */
export function notEmpty(picture, universe) {
  const first = (universe - 1) * SLOTS + 1;
  const last = universe * SLOTS;
  const fixture = picture.patch.find((patched) => {
    const start = (patched.universe - 1) * SLOTS + patched.address;
    return start <= last && start + patched.channels - 1 >= first;
  });
  const need = `This check needs universe ${universe} empty, so each channel is 0`;
  if (fixture) return `Fixture ${fixture.fixture} "${fixture.name}" is patched in universe ${universe}. ${need}`;
  const levels = picture.universes[universe - 1] ?? [];
  const held = levels.findIndex((level) => level > 0);
  if (held >= 0) return `Channel ${held + 1} of universe ${universe} is held at ${levels[held]}. ${need}`;
  return null;
}

/**
 * `hardware:dmx-out` once output 1 runs: `before` and `now` are its counters. `phase` is counting (the seconds run),
 * passed (they passed: the hang guard runs from here) or hung (the hang guard ended). "wait" until the seconds passed
 * and a frame was accepted, else the verdict.
 */
export function dmxOutStep(before, now, status, phase) {
  const change = {
    accepted: now.accepted - before.accepted,
    dropped: now.dropped - before.dropped,
    failed: now.failed - before.failed,
  };
  const counted = `${change.accepted} frames accepted, ${change.dropped} dropped, ${change.failed} failed`;
  if (status !== "Running") return { code: 1, text: `Output 1 is ${statusName(status)} now. ${counted}` };
  if (phase === "counting") return "wait";
  if (change.accepted === 0) return phase === "hung" ? { code: 1, text: `The adapter accepted no frame. ${counted}` } : "wait";
  return { code: change.failed === 0 ? 0 : 1, text: counted };
}

function statusName(status) {
  if (status === null) return "removed";
  if (typeof status === "string") return status;
  return `Reconnecting (${status.Reconnecting.failures} failed sends)`;
}
