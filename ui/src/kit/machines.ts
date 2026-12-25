// The state machines of the controls that have more than two states (design/RULES.md, rule 3; issue #102).
// One type lists the states, one table holds every pair of state and event. Nothing here knows the engine:
// a transition names the commands to send, as data.
/** The name of an engine command that a transition sends. */
type CommandName = string;

/** Where a pair of state and event leads, and what is sent on the way. */
export interface Step<S extends string, C extends CommandName = CommandName> {
  to: S;
  sends?: readonly C[];
  /** What happens, when the new state alone does not say it. */
  note?: string;
}

export interface Machine<S extends string, E extends string, T extends Step<S> = Step<S>> {
  title: string;
  start: S;
  /** Every state, with what it means on screen. */
  states: Record<S, string>;
  /** Every event, with what causes it. */
  events: Record<E, string>;
  /** Every pair. A pair that changes nothing leads to its own state. */
  table: Record<S, Record<E, T>>;
}

/** The one transition function of every machine: state and event in, new state and commands out. */
export function step<S extends string, E extends string>(machine: Machine<S, E>, state: S, event: E): Step<S> {
  return machine.table[state][event];
}

const stay = <S extends string>(to: S): Step<S, never> => ({ to });
const go = <S extends string, C extends CommandName = never>(to: S, sends: readonly C[] = [], note?: string): Step<S, C> =>
  note === undefined ? { to, sends } : { to, sends, note };

// ---- a press

export type PressEvent = "down" | "upShort" | "upLong" | "cancel";

/** A press of this time or more is a long press, in milliseconds (A 35). */
export const LONG_PRESS_MS = 350;

/** The pointer's measured time decides whether the press was a flash. */
export function pressUp(heldMs: number): "upShort" | "upLong" {
  return heldMs < LONG_PRESS_MS ? "upShort" : "upLong";
}

// ---- Blackout

/** Local input sources only. A pointer remembers the latch the engine reported when the press began. */
export type BlackoutGesture = "idle" | "space" | "pointer" | "unlatching" | "both" | "bothUnlatching";
type BlackoutEvent = PressEvent | "spaceDown" | "spaceUp";
type BlackoutInput = BlackoutEvent | "downLatched";
type BlackoutCommand = { Blackout: { on: boolean } } | { SetBlackoutLatch: { on: boolean } };
interface BlackoutStep extends Step<BlackoutGesture> {
  commands: readonly BlackoutCommand[];
}

const hold: BlackoutCommand = { Blackout: { on: true } };
const letGo: BlackoutCommand = { Blackout: { on: false } };
const latch: BlackoutCommand = { SetBlackoutLatch: { on: true } };
const unlatch: BlackoutCommand = { SetBlackoutLatch: { on: false } };

function blackoutTo(to: BlackoutGesture, ...commands: BlackoutCommand[]): BlackoutStep {
  return { to, commands, sends: commands.map((c) => "Blackout" in c ? "Blackout" : "SetBlackoutLatch") };
}

/** Repeated downs and unmatched ups leave the inputs as they were. */
function blackoutRow(state: BlackoutGesture, changes: Partial<Record<BlackoutInput, BlackoutStep>>): Record<BlackoutInput, BlackoutStep> {
  const same = blackoutTo(state);
  return { down: same, downLatched: same, upShort: same, upLong: same, cancel: same, spaceDown: same, spaceUp: same, ...changes };
}

export const blackout: Machine<BlackoutGesture, BlackoutInput, BlackoutStep> = {
  title: "Blackout",
  start: "idle",
  states: {
    idle: "No input held here. The engine may still report a latch or a hold from another window",
    space: "Space held",
    pointer: "Pointer held, pressed while the latch was off",
    unlatching: "Pointer held, pressed while the latch was on",
    both: "Space and pointer held, pointer pressed while the latch was off",
    bothUnlatching: "Space and pointer held, pointer pressed while the latch was on",
  },
  events: {
    down: "pointer down while the engine reports the latch off",
    downLatched: "pointer down while the engine reports the latch on",
    upShort: "pointer up before 350 ms",
    upLong: "pointer up after 350 ms or more",
    cancel: "pointer cancelled or capture lost",
    spaceDown: "Space down, outside a text field",
    spaceUp: "Space up, or the window loses focus or is hidden",
  },
  table: {
    idle: blackoutRow("idle", { down: blackoutTo("pointer", hold), downLatched: blackoutTo("unlatching", hold), spaceDown: blackoutTo("space", hold) }),
    space: blackoutRow("space", { down: blackoutTo("both"), downLatched: blackoutTo("bothUnlatching"), spaceUp: blackoutTo("idle", letGo) }),
    pointer: blackoutRow("pointer", { upShort: blackoutTo("idle", latch, letGo), upLong: blackoutTo("idle", letGo), cancel: blackoutTo("idle", letGo), spaceDown: blackoutTo("both") }),
    unlatching: blackoutRow("unlatching", { upShort: blackoutTo("idle", unlatch, letGo), upLong: blackoutTo("idle", unlatch, letGo), cancel: blackoutTo("idle", letGo), spaceDown: blackoutTo("bothUnlatching") }),
    both: blackoutRow("both", { upShort: blackoutTo("space", latch), upLong: blackoutTo("space"), cancel: blackoutTo("space"), spaceUp: blackoutTo("pointer") }),
    bothUnlatching: blackoutRow("bothUnlatching", { upShort: blackoutTo("space", unlatch), upLong: blackoutTo("space", unlatch), cancel: blackoutTo("space"), spaceUp: blackoutTo("unlatching") }),
  },
};

/** Apply the latch change before releasing the temporary hold, so a tap has no intervening bright frame. */
export function blackoutGesture(state: BlackoutGesture, event: BlackoutEvent, latched: boolean): { state: BlackoutGesture; commands: readonly BlackoutCommand[] } {
  const next = blackout.table[state][event === "down" && latched ? "downLatched" : event];
  return { state: next.to, commands: next.commands };
}

// ---- the target of a control: what it sent and the engine has not shown yet

/** `sent` counts the commands. `pending` is the last one, with the frame of the picture when its accepted reply came. */
export interface Target<T> {
  readonly sent: number;
  readonly pending?: { readonly value: T; readonly n: number; readonly repliedAt?: number };
}
export type TargetEvent<T> = { send: T } | { reply: number; accepted: boolean; frame: number | undefined } | { picture: number | undefined };

/** The next step starts from the last value sent. The first picture after the accepted reply of the last command ends the target. */
export function targetStep<T>(target: Target<T>, event: TargetEvent<T>): Target<T> {
  const { pending } = target;
  if ("send" in event) return { sent: target.sent + 1, pending: { value: event.send, n: target.sent + 1 } };
  if ("reply" in event) {
    if (pending?.n !== event.reply) return target;
    return event.accepted ? { sent: target.sent, pending: { ...pending, repliedAt: event.frame } } : { sent: target.sent };
  }
  return pending?.repliedAt !== undefined && pending.repliedAt !== event.picture ? { sent: target.sent } : target;
}

/** The control shows its target, else the value that the engine reports. */
export const shownValue = <T>(target: Target<T>, reported: T): T => (target.pending ? target.pending.value : reported);

// ---- dragging

type DragState = "idle" | "armed" | "dragging";
type DragEvent = "down" | "move" | "up" | "cancel";

/**
 * Every drag in the app: a look onto a group, a widget, a light in the universe grid, an item of a sequence,
 * the edge of a section. Below 8 px it was a press. Escape puts it back.
 */
export const drag: Machine<DragState, DragEvent> = {
  title: "Drag",
  start: "idle",
  states: {
    idle: "Nothing is dragged",
    armed: "Finger down, moved less than 8 px: still a press",
    dragging: "It follows the finger. Where it would land is marked",
  },
  events: {
    down: "finger or mouse goes down on it",
    move: "it moves 8 px or more",
    up: "it comes up",
    cancel: "Escape, or the pointer is lost",
  },
  table: {
    idle: { down: stay("armed"), move: stay("idle"), up: stay("idle"), cancel: stay("idle") },
    armed: { down: stay("armed"), move: stay("dragging"), up: go("idle", [], "it was a press: the press fires"), cancel: stay("idle") },
    dragging: {
      down: stay("dragging"),
      move: stay("dragging"),
      up: go("idle", [], "the control's command is sent once, with where it landed: one step for Undo"),
      cancel: go("idle", [], "it goes back where it was. Nothing is sent"),
    },
  },
};

// ---- a fader

type FaderState = "idle" | "dragging";
type FaderEvent = "down" | "move" | "up" | "cancel" | "wheelFocused" | "wheelElsewhere" | "key";

/**
 * Every fader (owner, Q3 in #426). A tap changes nothing: a drag moves the value by the distance, from where it was.
 * The wheel moves it only while it has the focus, else the page scrolls. The row names the command a change sends.
 */
export const fader: Machine<FaderState, FaderEvent> = {
  title: "Fader",
  start: "idle",
  states: {
    idle: "It shows the value the engine reports",
    dragging: "Finger down: the thumb follows the finger's distance",
  },
  events: {
    down: "finger or mouse goes down on the track",
    move: "it moves",
    up: "it comes up",
    cancel: "the pointer is lost, or the fader is switched off",
    wheelFocused: "a wheel or two-finger scroll over it, with the focus on it",
    wheelElsewhere: "a wheel or two-finger scroll over it, the focus elsewhere",
    key: "an arrow, Page up or down, Home or End",
  },
  table: {
    idle: {
      down: go("dragging", [], "the value and the place are kept. Nothing changes"),
      move: stay("idle"),
      up: stay("idle"),
      cancel: stay("idle"),
      wheelFocused: go("idle", [], "the distance adds up: each 100 px is one step, sent. The page does not scroll"),
      wheelElsewhere: go("idle", [], "nothing changes: the page scrolls"),
      key: go("idle", [], "the key's step, sent"),
    },
    dragging: {
      down: stay("dragging"),
      move: go("dragging", [], "the value at down plus the distance, sent when it changes"),
      up: go("idle", [], "it stays. A tap that did not move sent nothing"),
      cancel: go("idle", [], "it stays at the last value sent: no jump on live lights"),
      wheelFocused: go("dragging", [], "the finger has it: ignored"),
      wheelElsewhere: stay("dragging"),
      key: go("dragging", [], "the finger has it: ignored"),
    },
  },
};
