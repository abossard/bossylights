// What a gesture on a frame does: the look after it and the commands sent. A calculation.
// The catalog has no engine: this stands in for one that always says yes, so a frame can be played.
import { masterLevel, type CommandName } from "../controls/commands.ts";
import { MACHINES, blackoutGesture, step, type BlackoutGesture, type Machine } from "../controls/machines.ts";
import { ENGINE_GONE } from "../controls/situations.ts";
import type { Control } from "../controls/spec.ts";
import { inState, type Look } from "./look.ts";
import { place, placed, type Move } from "./place.ts";
import { stepped } from "./steps.ts";
import { USES, type Gesture, type Use } from "./uses.ts";

/** A gesture, with what it carries. */
export type Act =
  | { is: "press" }
  | { is: "down" }
  /** `long`: it was down for more than a short press. */
  | { is: "up"; long: boolean }
  /** The system took the touch while it was down (a palm, a scroll): no press. */
  | { is: "lost" }
  | { is: "release" }
  /** The key that holds: Space on Blackout. */
  | { is: "key"; down: boolean }
  | { is: "set"; value: number; value2: number }
  | { is: "pick"; option: string }
  | { is: "text"; text: string }
  | { is: "step"; by: -1 | 1 }
  | { is: "lift" }
  /** `by`: how far it went, for a control that is placed. */
  | { is: "drop"; by?: Move }
  /** An arrow key on a control that is placed: one step, with Shift one step wider or narrower. */
  | { is: "nudge"; by: Move }
  | { is: "cancel" }
  | { is: "remove" };

/** A command as a frame shows it: its name and the value the gesture carried. */
export interface Sent {
  name: CommandName;
  value: string;
}

export interface Result {
  look: Look;
  sent: readonly Sent[];
}

function gestureOf(act: Act): Gesture | undefined {
  switch (act.is) {
    case "up":
      return act.long ? "upLong" : "upShort";
    case "key":
      return act.down ? "keyDown" : "keyUp";
    case "press":
    case "down":
    case "lost":
    case "release":
    case "pick":
    case "lift":
    case "drop":
    case "cancel":
      return act.is;
    case "set":
    case "text":
    case "step":
    case "remove":
    case "nudge":
      return undefined;
  }
}

/** The look after a gesture and what was sent. A control that is gone or off does nothing. */
export function act(control: Control, before: Look, gesture: Act): Result {
  // A refusal is said once: the next gesture takes it away.
  const look = { ...before, refused: "" };
  const nothing: Result = { look, sent: [] };
  if (look.gone || look.words || (look.off && !look.offOption)) return nothing;
  // Learn waits: the press, or the pick of an option, picks the control and does not fire it. Escape ends Learn.
  if (look.learn) {
    if (gesture.is === "cancel") return { look: { ...look, learn: false }, sent: [] };
    return gesture.is === "press" || gesture.is === "down" || gesture.is === "pick" ? { look, sent: [{ name: "StartLearn", value: control.id }] } : nothing;
  }
  if (control.id === "top.trouble" || control.id === "top.show.save-as") return saveAct(control.id, look, gesture);
  if (control.id === "menubar.stop-engine") return stopAct(look, gesture);
  const done = withMachine(control, look, gesture);
  // Without the engine, a drop that would send is refused: the drag ends, nothing is sent.
  if (look.offline && gesture.is === "drop" && done.sent.length > 0) return { look: { ...done.look, refused: ENGINE_GONE }, sent: [] };
  return done;
}

/** Saving from a trouble notice or from the show menu. The catalog stands in for a successful write. */
function saveAct(id: string, look: Look, gesture: Act): Result {
  const saved = { ...look, on: false, gone: id === "top.trouble" ? "Show file saved" : "" };
  if (look.on) {
    if (gesture.is === "text" && gesture.text.trim()) {
      return { look: saved, sent: [{ name: "SaveShowAs", value: gesture.text }] };
    }
    return { look: gesture.is === "cancel" ? { ...look, on: false } : look, sent: [] };
  }
  if (gesture.is === "pick" && look.options.includes(gesture.option)) {
    if (gesture.option === "Retry save") return { look: saved, sent: [{ name: "RetrySave", value: "" }] };
    if (gesture.option === "Save as…") return { look: { ...look, on: true }, sent: [] };
  }
  const choosing = id === "top.show.save-as" && gesture.is === "press";
  return { look: choosing ? { ...look, on: true } : look, sent: [] };
}

/** Press with autosave active stops at once. A save problem first opens the choice to cancel or stop. */
function stopAct(look: Look, gesture: Act): Result {
  if (look.on) {
    if (gesture.is === "pick" && gesture.option === "Stop without saving") {
      return { look: { ...look, on: false, gone: "Engine stopped" }, sent: [{ name: "Stop", value: "" }] };
    }
    return { look: gesture.is === "cancel" ? { ...look, on: false } : look, sent: [] };
  }
  if (gesture.is !== "press") return { look, sent: [] };
  return look.variant ? { look: { ...look, on: true }, sent: [] } : { look, sent: [{ name: "Stop", value: "" }] };
}

function isBlackoutInput(value: string): value is BlackoutGesture {
  return Object.hasOwn(MACHINES.blackout.states, value);
}

/** This frame plays an engine which accepts each command. The real window gets the same latch and hold from its subscription. */
function blackoutAct(control: Control, look: Look, gesture: Act): Result {
  const event = gestureOf(gesture);
  const input = event === "lost" ? "cancel" : event === "keyDown" ? "spaceDown" : event === "keyUp" ? "spaceUp" : event;
  if (input !== "down" && input !== "upShort" && input !== "upLong" && input !== "cancel" && input !== "spaceDown" && input !== "spaceUp") return { look, sent: [] };
  let latched = look.variant === "latched";
  const next = blackoutGesture(isBlackoutInput(look.at) ? look.at : "idle", input, latched);
  const sent: Sent[] = [];
  for (const command of next.commands) {
    if ("SetBlackoutLatch" in command) {
      latched = command.SetBlackoutLatch.on;
      sent.push({ name: "SetBlackoutLatch", value: `on: ${latched}` });
    } else {
      sent.push({ name: "Blackout", value: `on: ${command.Blackout.on}` });
    }
  }
  const picture = inState(control, latched ? "latched" : next.state === "idle" ? "off" : "held");
  return { look: { ...picture, at: next.state, song: look.song, offline: look.offline }, sent };
}

function withMachine(control: Control, look: Look, gesture: Act): Result {
  if (control.machine === "blackout") return blackoutAct(control, look, gesture);
  const result = plainAct(control, look, gesture);
  // Whether a song plays and whether the engine is there are facts of the frame: no gesture changes them.
  const plain = { ...result, look: { ...result.look, song: look.song, offline: look.offline } };
  const use = USES[control.id];
  const kind = gestureOf(gesture);
  const events = use && kind ? use.on[kind] : undefined;
  // A control with a machine that reports down and up: what its machine does not list does nothing.
  if (use && !events && (gesture.is === "down" || gesture.is === "up" || gesture.is === "lost")) return { look, sent: [] };
  // The gesture changes the look, the machine keeps its own place.
  // A drop where it started: a placed thing back at its place, any other thing that went nowhere.
  const stayed = gesture.is === "drop" && (placed(control.id) ? plain.look.sub === look.sub : gesture.by !== undefined && gesture.by.across === 0 && gesture.by.down === 0);
  return use && events ? machineAct(control, { ...plain.look, at: look.at }, use, events, stayed) : plain;
}

/** A control with a machine: the events run through it, the machine names what is sent. `stayed`: it was dropped where it started. */
function machineAct(control: Control, look: Look, use: Use, events: readonly string[], stayed: boolean): Result {
  const machine = MACHINES[use.machine] as Machine<string, string>;
  const first = control.sends[0];
  const sent: Sent[] = [];
  let at = look.at || machine.start;
  for (const event of events) {
    const from = at;
    const next = step(machine, from, event);
    at = next.to;
    // The row names what the control sends: an explainer plays the machine on its own model and sends nothing.
    for (const name of (next.sends ?? []).filter((n) => control.sends.includes(n))) sent.push({ name, value: "" });
    // A lamp sends its own command. A drop sends the command of what was dragged, once. Dropped where it started, it sends nothing.
    if (use.machine === "indicator" && event === "press" && first) sent.push({ name: first, value: `on: ${at === "ready" || at === "on"}` });
    if (use.machine === "drag" && from === "dragging" && event === "up" && first && !stayed) sent.push({ name: first, value: placed(control.id) ? look.sub : "where it landed" });
  }
  const shows = (look.song ? undefined : use.noSong?.[at]) ?? use.shows?.[at];
  // Not listed: the look stays. Empty: back to plain, with what the gesture itself changed.
  const next = shows === undefined ? look : shows === "" ? { ...look, variant: "" } : inState(control, shows);
  return { look: { ...next, at, song: look.song, offline: look.offline, refused: "" }, sent };
}

/** A press on these picks the thing: it stays marked. */
const PICKS = new Set<Control["kit"]>(["Item.row", "Item.tile", "Item.cell", "Block.bar"]);

/** A press picks it: it sends nothing of its own, or what it sends is for a drag. */
const picks = (control: Control) => PICKS.has(control.kit) && (control.sends.length === 0 || USES[control.id]?.machine === "drag");

/** A control with no machine: its primitive says what a gesture means, the row names the command. */
function plainAct(control: Control, look: Look, gesture: Act): Result {
  const first = control.sends[0];
  const send = (value = ""): Sent[] => (first ? [{ name: first, value }] : []);
  switch (gesture.is) {
    case "press": {
      if (control.kit === "Button.toggle") return flip(control, look);
      if (control.id === "menubar.item") return { look: { ...look, on: !look.on }, sent: [] };
      const words = WORDS[control.id];
      if (words) return { look: { ...look, ...nextWords(words, look) }, sent: send() };
      const goes = GOES[control.id];
      if (goes) return { look: inState(control, goes), sent: send() };
      return { look: picks(control) ? { ...look, on: !look.on } : look, sent: send() };
    }
    // A pad with no machine of its own plays in an explainer: down is a flash, a short press latches.
    case "down":
      return { look: { ...look, variant: "flash", on: true }, sent: send() };
    case "up":
      return { look: { ...look, variant: gesture.long ? "idle" : "manual", on: !gesture.long }, sent: [] };
    // A lost touch ends like a hold: no press.
    case "lost":
      return { look: { ...look, variant: "idle", on: false }, sent: [] };
    case "set":
      return { look: { ...look, value: gesture.value, value2: gesture.value2 }, sent: send(control.kit === "XY.position" ? `pan ${gesture.value}, tilt ${gesture.value2}` : String(first === "SetMaster" ? masterLevel(gesture.value) : gesture.value)) };
    case "pick":
      return gesture.option === look.offOption ? { look, sent: [] } : { look: { ...look, picked: gesture.option }, sent: send(gesture.option) };
    case "text":
      return { look: { ...look, picked: gesture.text }, sent: send(gesture.text) };
    case "step": {
      const side = look.options[gesture.by < 0 ? 0 : 1] ?? "";
      if (side === look.offOption) return { look, sent: [] };
      const to = stepped(control.id, look.sub, gesture.by, look.options);
      return to ? { look: { ...look, ...to }, sent: send(to.sub) } : { look, sent: send(side) };
    }
    case "remove": {
      const name = control.sends.find((n) => n.startsWith("Remove")) ?? first;
      return { look, sent: name ? [{ name, value: "" }] : [] };
    }
    case "nudge": {
      const to = place(control.id, look.sub, gesture.by);
      return to === undefined || to === look.sub ? { look, sent: [] } : { look: { ...look, sub: to }, sent: send(to) };
    }
    // Where a placed control lands. The drag machine sends it.
    case "drop": {
      const to = gesture.by && look.at === "dragging" ? place(control.id, look.sub, gesture.by) : undefined;
      return { look: to === undefined ? look : { ...look, sub: to }, sent: [] };
    }
    case "release":
    case "key":
    case "lift":
    case "cancel":
      return { look, sent: [] };
  }
}

/** A press that takes it away: the state it is in after it was used. Data. */
export const GOES: Record<string, string> = {
  "looks.autopilot.use-style": "gone while in use",
};

/** A button that goes through words of its own: the steps of a walk, a trace played. Data. */
export const WORDS: Record<string, readonly Pick<Look, "label" | "sub">[]> = {
  "how.walk.step": [
    { label: "Start", sub: "" },
    { label: "Next", sub: "Step 1 of 4: Press" },
    { label: "Next", sub: "Step 2 of 4: Command" },
    { label: "Next", sub: "Step 3 of 4: Engine" },
    { label: "Again", sub: "Step 4 of 4: Lights" },
  ],
  "modules.trace": [
    { label: "Trace", sub: "" },
    { label: "Trace", sub: "Played: Controller, Playback, Mixer, Output" },
  ],
};

/** The words after a press: the next, and after the last the first step again. */
function nextWords(words: readonly Pick<Look, "label" | "sub">[], look: Look): Pick<Look, "label" | "sub"> {
  const at = words.findIndex((w) => w.label === look.label && w.sub === look.sub);
  return words[at + 1] ?? words[1] ?? look;
}

/** A toggle goes to the other of its first two states. With two commands the first turns it on, the second off. */
function flip(control: Control, look: Look): Result {
  const other = control.states
    .slice(0, 2)
    .map((state) => inState(control, state))
    .find((state) => state.on !== look.on || state.label !== look.label);
  const next = other ?? { ...look, on: !look.on };
  const [onCommand, offCommand] = control.sends;
  if (!onCommand) return { look: next, sent: [] };
  return { look: next, sent: [offCommand ? { name: next.on ? onCommand : offCommand, value: "" } : { name: onCommand, value: `on: ${next.on}` }] };
}
