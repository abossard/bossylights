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

// ---- the hand in the 3D picture of the Visualizer (VISUALIZER-ROOM)

export type RoomAxis = "X" | "Y" | "Z";

/** A shift by the keys: what it changes, its axis when the operator pressed one, and the text of its value. */
export interface Asked {
  readonly act: "place" | "angle";
  readonly axis: RoomAxis | undefined;
  readonly text: string;
}

/** A wall, a booth or a truss by its number, or a side of the room: what a press in Edit room selects and a drag then moves. */
export type RoomPart = { readonly thing: number } | { readonly truss: number } | { readonly side: "Left" | "Right" | "Back" | "Front" };
export const samePart = (one: RoomPart | undefined, other: RoomPart | undefined): boolean => JSON.stringify(one) === JSON.stringify(other);
/** A point of the room, in m. */
export type RoomPoint = readonly [number, number, number];

/**
 * Watching: a press selects a fixture, and a drag moves the eye. Ready: Edit room is on, and a drag moves what is selected under it. Asking: the desk waits for an axis and a value.
 * Measuring: a press gives a point. With 2 points there is a distance, and the next press is the first point again.
 */
type Editing = { readonly is: "ready" } | ({ readonly is: "asking" } & Asked) | { readonly is: "measuring"; readonly points: readonly RoomPoint[] };
/** While Edit room is on, `marked` is the selected wall, booth or side. */
export type Hand = { readonly is: "watching" } | (Editing & { readonly marked: RoomPart | undefined });
/** `edit`: the button Edit room. `measure`: the button Measure. `gone`: the view hides, goes to 2D or to its own window, or the engine is lost. `selection`: other fixtures are selected. `sent`: the act went to the engine. `ask`: M, R or its button. `mark`: a press on a wall, a booth or a side, and the second one takes the mark away. */
export type HandEvent = "edit" | "measure" | "escape" | "gone" | "selection" | "sent" | { readonly ask: Asked["act"] } | { readonly axis: RoomAxis } | { readonly text: string } | { readonly mark: RoomPart } | { readonly point: RoomPoint };

export const WATCHING: Hand = { is: "watching" };

export function handStep(hand: Hand, event: HandEvent): Hand {
  if (event === "gone") return WATCHING;
  if (event === "edit") return hand.is === "watching" ? { is: "ready", marked: undefined } : WATCHING;
  if (hand.is === "watching") return hand;
  const { marked } = hand;
  const ready: Hand = { is: "ready", marked };
  if (event === "measure") return hand.is === "measuring" ? ready : { is: "measuring", points: [], marked };
  if (typeof event === "object") {
    if ("ask" in event) return { is: "asking", act: event.ask, axis: undefined, text: "", marked };
    if ("mark" in event) return { ...hand, marked: samePart(marked, event.mark) ? undefined : event.mark };
  }
  switch (hand.is) {
    case "ready":
      return event === "escape" ? WATCHING : hand;
    case "asking":
      if (typeof event === "string") return ready;
      if ("axis" in event) return hand.text === "" ? { ...hand, axis: event.axis } : hand;
      return "text" in event ? { ...hand, text: event.text } : hand;
    case "measuring":
      if (event === "escape") return ready;
      return typeof event === "object" && "point" in event ? { ...hand, points: hand.points.length === 1 ? [...hand.points, event.point] : [event.point] } : hand;
  }
}

const ACT_KEYS: Readonly<Record<string, Asked["act"]>> = { m: "place", r: "angle" };
const AXIS_KEYS: Readonly<Record<string, RoomAxis>> = { x: "X", y: "Y", z: "Z" };

/** What `key` means for the hand, or undefined when it means nothing. The letters of a unit count only after a digit, so M starts a shift before it. */
export function handKey(hand: Hand, key: string): HandEvent | undefined {
  if (hand.is === "watching") return undefined;
  if (key === "Escape") return "escape";
  const letter = key.toLowerCase();
  if (hand.is === "asking") {
    if (key === "Backspace") return { text: hand.text.slice(0, -1) };
    const unit = /\d/.test(hand.text) && (hand.act === "place" ? /^[cm ]$/ : /^[° ]$/).test(letter);
    if (unit || /^[\d.,+=-]$/.test(letter)) return { text: hand.text + letter };
    const axis = AXIS_KEYS[letter];
    if (axis !== undefined) return { axis };
  }
  const ask = ACT_KEYS[letter];
  return ask === undefined ? undefined : { ask };
}

// ---- dragging

type DragState = "idle" | "armed" | "dragging";
type DragEvent = "down" | "move" | "up" | "cancel";

/**
 * Every drag in the app: a cue stack onto a group, a widget, a light in the universe grid, a cue of a cue stack,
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
