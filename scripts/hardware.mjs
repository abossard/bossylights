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
  light: `npm run hardware:light -- --maker "Generic" --model "Generic RGB" --mode "RGB" --address 1 [--seconds 5]

Lights one light at full for the given seconds, then makes it dark again.
Only its intensity and colour channels move: never haze, strobe, sound, macro, reset, pan or tilt.
Connect: the adapter and one light, set to the mode and the address you name (universe of output 1).
You see: the light is on, then dark.
  The light is on.
  The light is dark again. Did it go on, then dark?
At Patch, each other channel goes to its rest from the fixture file: a mover goes to its rest position.
A fixture with no intensity and no colour channel (a hazer) is refused. Blackout must be off, Master full.
The engine needs the fixture library: npm run engine -- --fixtures fixtures/qlcplus`,
};

/** Validated seconds and wait, or the name of the first invalid duration option. */
export function durationsFor(command, tokens) {
  const durations = { seconds: command === "dmx-out" ? 10 : command === "light" ? 5 : undefined, wait: 20 };
  for (const { kind, name, value, inlineValue } of tokens) {
    if (kind !== "option" || (name !== "seconds" && name !== "wait")) continue;
    if (value === undefined || value.trim() === "" || (!inlineValue && value.length > 1 && value.startsWith("-"))) {
      return { invalid: name };
    }
    const seconds = Number(value);
    if (!Number.isFinite(seconds) || seconds < 0) return { invalid: name };
    durations[name] = seconds === 0 ? 0 : seconds;
  }
  return durations;
}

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

/** The name of the fixture `hardware:light` patches, so that a later run finds one it left. */
export const NAME = "hardware check";

/** The colours the rig writes for a hold of colour (`crates/rig/src/lib.rs:524-545`). */
const COLOURS = new Set(["Red", "Green", "Blue", "White", "Cyan", "Magenta", "Yellow"]);

/** Why the light cannot answer now, from the picture's state: Blackout, or Master not full. Else null. */
export function dimmed(state) {
  if (state.blackout) return "Blackout is on: the light cannot answer. Let Blackout go first";
  if (state.master !== 255) return `Master is at ${state.master}: the light cannot answer at full. Set Master full first`;
  return null;
}

/** The fixture an earlier run left patched (it ended when the engine went away), or null. */
export const leftOver = (patch) => patch.find((patched) => patched.name === NAME)?.fixture ?? null;

/** Why the `reply` to the `Unpatch` of a fixture an earlier run left stops the check, or null. */
export function leftOverReply(fixture, reply) {
  if (reply === "Accepted") return null;
  if (reply === "Closed") return "The engine is gone";
  return `The engine refused to remove fixture ${fixture}: ${JSON.stringify(reply.Refused?.reason ?? reply)}`;
}

/** What the owner reads when the library has no `maker` `model`: the 5 best matches of `Search`, as options. */
export function notFound(maker, model, matches) {
  const lines = matches.slice(0, 5).map((match) => `  --maker "${match.maker}" --model "${match.model}"`);
  return [`No fixture "${maker}" "${model}" in the library.`, ...(lines.length > 0 ? ["Best matches:", ...lines] : [])].join("\n");
}

/** The library while a check waits for it: "ok" once read, "wait" while read, or a refusal. */
export function libraryStep(library) {
  if (library === "Reading") return "wait";
  if (library?.Read) return "ok";
  return { refusal: "The engine has no fixture library" };
}

/**
 * What `hardware:light` holds on `mode` of the `Fixture` reply, from the engine's function of each channel: the
 * intensity always (a light with no dimmer scales its colour by it), the colour when the mode has one the rig writes.
 * A mode with neither is refused before anything is patched: fog is never a `Dimmer` in the engine's roles.
 */
export function lightPlan(fixture, mode) {
  const found = fixture.modes.find((m) => m.name === mode);
  if (!found) {
    const modes = fixture.modes.map((m) => `"${m.name}"`).join(", ");
    return { refusal: `${fixture.maker} ${fixture.model} has no mode "${mode}". Its modes: ${modes}` };
  }
  const functions = found.channels.map((channel) => channel.function);
  const colour = functions.some((role) => COLOURS.has(role));
  if (!colour && !functions.includes("Dimmer")) {
    return { refusal: "Nothing to light: the mode has no intensity and no colour channel" };
  }
  return { colour };
}

/** The holds of `hardware:light` on `fixture`: intensity full, then white at full where the mode has colour. */
export function holds(fixture, plan) {
  const target = { Fixture: { fixture } };
  const intensity = { SetIntensity: { target, intensity: 65535 } };
  if (!plan.colour) return [intensity];
  return [intensity, { SetColour: { target, red: 65535, green: 65535, blue: 65535 } }];
}

/**
 * Whether a frame with the holds on `fixture` went to the adapter. `seen` is null, or the accepted count of output 1
 * in the first picture whose held lights show a part of the fixture: that picture's frame has the holds. Answers
 * the new `seen`, and `given` once the count rose by 2 past it: the count of a picture can be one frame behind its
 * held lights, so one more frame never counts a frame from before the holds.
 */
export function frameStep(seen, picture, fixture) {
  const accepted = picture.state.outputs[0]?.counters.accepted ?? 0;
  if (seen !== null) return { seen, given: accepted > seen + 1 };
  const patched = picture.patch.find((p) => p.fixture === fixture);
  const held = (light) =>
    light.light >= patched.first &&
    light.light < patched.first + patched.lights &&
    (light.intensity !== null || light.colour !== null);
  return { seen: patched && picture.lights.some(held) ? accepted : null, given: false };
}

/** What stops a light that is on, in the picture: output 1 not running, Blackout, Master. Else null. */
export function broken(picture) {
  const status = picture.state.outputs[0]?.status ?? null;
  if (status !== "Running") return `Output 1 is ${statusName(status)} now`;
  if (picture.state.blackout) return "Blackout went on: the light cannot answer";
  if (picture.state.master !== 255) return `Master went to ${picture.state.master}: the light cannot answer at full`;
  return null;
}

/**
 * The event of the engine's `answer` to a command sent `to` patch, hold or unpatch. The engine can also answer
 * "Stopping" or "Failed" (`crates/wire/src/lib.rs`, Reply): the command was not done, as a refusal.
 */
export function answerEvent(to, answer) {
  if (answer === "Closed") return { type: "closed" };
  if (answer?.Refused) return { type: "refused", to, reason: answer.Refused.reason };
  if (to === "patch" && answer?.Patched) return { type: "patched", fixture: answer.Patched.fixture };
  if (to === "hold" && (answer === "Accepted" || answer?.Grabbed)) return { type: "taken", to };
  if (to === "unpatch" && answer === "Accepted") return { type: "taken", to };
  return { type: "refused", to, reason: answer };
}

/**
 * The machine of `hardware:light` from the Patch on (plans/505.md, part 2). A state is `{ name, fixture, code, plan }`;
 * `name` is patching, stopping (Ctrl-C while patching), lighting, on, unpatching or end. An event is `{ type }` with:
 * patched `{ fixture }`, refused `{ to, reason }` (to: patch, hold or unpatch), taken `{ to }`, given (a frame with
 * the holds went to the adapter), elapsed (the seconds), guard, interrupt (Ctrl-C), broken `{ why }`, closed.
 * Answers the next state and its effects: `send` a command `as` patch, hold or unpatch, `watch` a frame or the light,
 * start the `timer` of the seconds, `say` a line. At end, `code` is the exit code.
 */
export function lightStep(state, event) {
  const to = (name, code, effects) => ({ state: { ...state, name, code }, effects });
  const unpatch = (code, say) => to("unpatching", code, [
    ...(say ? [{ say }] : []),
    { send: { Unpatch: { fixture: state.fixture } }, as: "unpatch" },
  ]);
  const end = (code, say) => to("end", code, [{ say }]);
  const same = { state, effects: [] };
  if (state.name === "end") return same;
  if (event.type === "closed") {
    const left = state.fixture === null ? "" : ` Fixture ${state.fixture} can stay patched and lit`;
    return end(1, `The engine is gone.${left}`);
  }
  const refused = event.type === "refused" ? event : null;
  switch (state.name) {
    case "patching":
    case "stopping":
      if (event.type === "patched") {
        const next = { ...state, fixture: event.fixture };
        if (state.name === "stopping") {
          return {
            state: { ...next, name: "unpatching", code: 1 },
            effects: [{ send: { Unpatch: { fixture: event.fixture } }, as: "unpatch" }],
          };
        }
        return {
          state: { ...next, name: "lighting" },
          effects: [...holds(event.fixture, state.plan).map((send) => ({ send, as: "hold" })), { watch: "frame" }],
        };
      }
      if (refused?.to === "patch") return end(1, `The engine refused the patch: ${reason(refused.reason)}`);
      if (event.type === "interrupt" && state.name === "stopping") {
        return end(1, `${STOPPED} The fixture "${NAME}" can stay patched: the next check removes it.`);
      }
      if (event.type === "interrupt") return to("stopping", state.code, []);
      return same;
    case "lighting":
      if (event.type === "given") return to("on", 0, [{ say: "The light is on." }, { timer: "seconds" }, { watch: "light" }]);
      if (event.type === "guard") return unpatch(1, "The adapter accepts no frame");
      if (event.type === "interrupt") return unpatch(1);
      if (event.type === "broken") return unpatch(1, event.why);
      if (refused?.to === "hold") return unpatch(1, `The engine refused the hold: ${reason(refused.reason)}`);
      return same;
    case "on":
      if (event.type === "elapsed" || event.type === "interrupt") return unpatch(state.code);
      if (event.type === "broken") return unpatch(1, event.why);
      if (refused?.to === "hold") return unpatch(1, `The engine refused the hold: ${reason(refused.reason)}`);
      return same;
    case "unpatching":
      if (event.type === "taken" && event.to === "unpatch") {
        return end(state.code, state.code === 0 ? "The light is dark again. Did it go on, then dark?" : "The light is dark again.");
      }
      if (refused?.to === "unpatch") return end(1, `Fixture ${state.fixture} stays patched: ${reason(refused.reason)}`);
      if (event.type === "interrupt") {
        return end(1, `${STOPPED} Fixture ${state.fixture} can stay patched and lit: the next check removes it.`);
      }
      return same;
    default:
      return same;
  }
}

const STOPPED = "Stopped by a second Ctrl-C.";
const reason = (refusal) => (typeof refusal === "string" ? refusal : JSON.stringify(refusal));
