// The state machines of the controls that have more than two states (docs/coding.md, rule 3; issue #102).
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

/** Runs a list of events from the start. The states passed through and every command sent, in order. */
export function walk<S extends string, E extends string>(machine: Machine<S, E>, events: readonly E[]): { states: S[]; sent: CommandName[] } {
  const states: S[] = [machine.start];
  const sent: CommandName[] = [];
  for (const event of events) {
    const next = step(machine, states[states.length - 1] ?? machine.start, event);
    states.push(next.to);
    sent.push(...(next.sends ?? []));
  }
  return { states, sent };
}

const stay = <S extends string>(to: S): Step<S, never> => ({ to });
const go = <S extends string, C extends CommandName = never>(to: S, sends: readonly C[] = [], note?: string): Step<S, C> =>
  note === undefined ? { to, sends } : { to, sends, note };

// ---- a look pad

type PadState = "off" | "flash" | "on" | "onDown";
export type PressEvent = "down" | "upShort" | "upLong" | "cancel";
type PadEvent = PressEvent | "release";
type PadCommand = "StartLook" | "EndFlash" | "StopLook";

/** The pointer's measured time decides whether the press was a flash. */
export function pressUp(heldMs: number): "upShort" | "upLong" {
  return heldMs < 350 ? "upShort" : "upLong";
}

/**
 * A look pad on the Console. It fires on finger down, so it feels instant: a short press latches,
 * a long hold was a flash. Who else runs the look (show, autopilot) is the engine's report and
 * changes the pad's colour, not this machine: for the hand, a pad run by others is `off`.
 */
export const pad: Machine<PadState, PadEvent, Step<PadState, PadCommand>> = {
  title: "Look pad",
  start: "off",
  states: {
    off: "Not run by hand. Dark body, or the colour of who runs it (show, autopilot)",
    flash: "Finger down on a pad that was off: the look runs, pink, with the paper frame",
    on: "Runs by hand, latched: pink, NOW flag",
    onDown: "Finger down on a pad that runs: nothing changes yet",
  },
  events: {
    down: "finger, mouse or mapped pad goes down",
    upShort: "it comes up before 350 ms",
    upLong: "it comes up after 350 ms or more",
    cancel: "the pointer or its capture is lost",
    release: "Release for this look, or Release all",
  },
  table: {
    off: { down: go("flash", ["StartLook"]), upShort: stay("off"), upLong: stay("off"), cancel: stay("off"), release: stay("off") },
    flash: {
      down: stay("flash"),
      upShort: go("on", [], "it was a press: the look stays on"),
      upLong: go("off", ["EndFlash"], "it was a flash: nothing stays held"),
      cancel: go("off", ["EndFlash"]),
      release: go("off", [], "released under the finger: lifting it does nothing more"),
    },
    on: { down: stay("onDown"), upShort: stay("on"), upLong: stay("on"), cancel: stay("on"), release: go("off") },
    onDown: {
      down: stay("onDown"),
      upShort: go("off", ["StopLook"], "pad off: what is under it shows in the next frame"),
      upLong: go("off", ["StopLook"], "pad off: what is under it shows in the next frame"),
      cancel: stay("on"),
      release: go("off"),
    },
  },
};

/** Only the press belongs to the window. On down, the engine picture says whether a manual play already exists. */
export type PadGesture = "idle" | "starting" | "stopping";
export function padGesture(gesture: PadGesture, event: PressEvent, running: boolean): { state: PadGesture; command: PadCommand | undefined } {
  const from = gesture === "starting" ? "flash" : gesture === "stopping" ? "onDown" : running ? "on" : "off";
  const next = pad.table[from][event];
  return { state: next.to === "flash" ? "starting" : next.to === "onDown" ? "stopping" : "idle", command: next.sends?.[0] };
}

// ---- Play on lights

type PlayState = "off" | "flash" | "on" | "onDown";

/** 'Play on lights' of the Looks editor: a pad whose look gives back what it touched when it stops. Nothing is kept. */
export const playPad: Machine<PlayState, PadEvent> = {
  title: "Play on lights",
  start: "off",
  states: {
    off: "The look does not play",
    flash: "Finger down: the look runs",
    on: "The look runs by hand until the next press",
    onDown: "Finger down while it runs: nothing changes yet",
  },
  events: pad.events,
  table: {
    off: { down: go("flash", ["StartLook"]), upShort: stay("off"), upLong: stay("off"), cancel: stay("off"), release: stay("off") },
    flash: { down: stay("flash"), upShort: go("on"), upLong: go("off", ["EndFlash"]), cancel: go("off", ["EndFlash"]), release: go("off") },
    on: { down: stay("onDown"), upShort: stay("on"), upLong: stay("on"), cancel: stay("on"), release: go("off") },
    onDown: { down: stay("onDown"), upShort: go("off", ["EndFlash"], "it gives back what it touched"), upLong: go("off", ["EndFlash"]), cancel: stay("on"), release: go("off") },
  },
};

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

// ---- the tempo: the picked feed, or the hand

type TempoState = "feed" | "oneTap" | "tap";
type TempoEvent = "tap" | "lapse" | "back" | "feedPicked";

/**
 * Who drives the beat (owner's decision 23): the feed picked on In/Out, until the hand taps. Taps hold
 * until the words 'from Tap' are pressed. They never end by themselves: not with the next song, not with LIVE.
 * With Tap as the picked feed there is no way back to give: the words say 'from Tap' and are no button.
 */
export const tempo: Machine<TempoState, TempoEvent> = {
  title: "Tempo: the feed or the hand",
  start: "feed",
  states: {
    feed: "The picked feed drives the beat. Beside the tempo: 'from VirtualDJ', plain words",
    oneTap: "One tap: the beat dots restart. The tempo is still the feed's",
    tap: "Taps drive the beat. Beside the tempo: 'from Tap', pink, a button",
  },
  events: {
    tap: "Tap, or its mapped control",
    lapse: "no second tap came within two seconds",
    back: "the words 'from Tap' are pressed",
    feedPicked: "a tempo feed is picked on In/Out",
  },
  table: {
    feed: { tap: go("oneTap", ["TapTempo"]), lapse: stay("feed"), back: stay("feed"), feedPicked: stay("feed") },
    oneTap: {
      tap: go("tap", ["TapTempo"], "the second tap: the beat follows the taps"),
      lapse: go("feed", [], "one tap alone changes no tempo"),
      back: stay("oneTap"),
      feedPicked: stay("feed"),
    },
    tap: {
      tap: go("tap", ["TapTempo"]),
      lapse: stay("tap"),
      back: go("feed", ["ReleaseTempo"], "the beat is the feed's again, at once"),
      feedPicked: go("feed", [], "picking a feed is a way back too"),
    },
  },
};

// ---- one of the four indicators beside the LIVE switch

type IndicatorState = "ready" | "on" | "off" | "offLive";
type IndicatorEvent = "press" | "liveOn" | "liveOff";

/**
 * DJ link, Recording, Autopilot, Lock: each is on or turned off, and in effect only while LIVE is on.
 * A press sends the indicator's own command (SetFollowDj, SetRecording, SetAutopilot, SetLock).
 * The Autopilot button in the Running panel is this same state, shown a second time.
 */
export const indicator: Machine<IndicatorState, IndicatorEvent> = {
  title: "LIVE indicator",
  start: "ready",
  states: {
    ready: "A mute ring and 'Ready': starts with LIVE",
    on: "A solid paper lamp and 'On': in effect now. Recording is red",
    off: "A dashed ring, the name struck through: turned off",
    offLive: "The same look as off, while LIVE is on",
  },
  events: {
    press: "the indicator, or its mapped control",
    liveOn: "LIVE turns on",
    liveOff: "LIVE turns off",
  },
  table: {
    ready: { press: go("off", [], "its own command, off"), liveOn: stay("on"), liveOff: stay("ready") },
    on: { press: go("offLive", [], "its own command, off"), liveOn: stay("on"), liveOff: stay("ready") },
    off: { press: go("ready", [], "its own command, on"), liveOn: stay("offLive"), liveOff: stay("off") },
    offLive: { press: go("on", [], "its own command, on"), liveOn: stay("offLive"), liveOff: stay("off") },
  },
};

// ---- Learn

type LearnState = "off" | "pick" | "wait";
type LearnEvent = "press" | "hold" | "pick" | "moved" | "cancel" | "lockOn";

/**
 * Learn: pick a control on screen, then move a control on the hardware. Pressed again, Learn ends.
 * Held, Learn picks itself (the owner's review: 'Learn itself should be learnable'): one hardware button then starts and ends Learn.
 */
export const learn: Machine<LearnState, LearnEvent> = {
  title: "Learn",
  start: "off",
  states: {
    off: "Every control does what it does",
    pick: "Step 1 of 2: the next press on a control picks it and does not fire it",
    wait: "Step 2 of 2: waiting for a hardware control to move",
  },
  events: {
    press: "the Learn button, or the hardware control mapped to it",
    hold: "the Learn button is held for more than 350 ms",
    pick: "a press on a control that can be learned",
    moved: "a control on the hardware moves, other than the one mapped to Learn",
    cancel: "Escape",
    lockOn: "the lock comes into effect: LIVE on with Lock on",
  },
  table: {
    off: { press: stay("pick"), hold: go("wait", ["StartLearn"], "Learn picked itself"), pick: stay("off"), moved: stay("off"), cancel: stay("off"), lockOn: stay("off") },
    pick: { press: stay("off"), hold: go("wait", ["StartLearn"], "Learn picked itself"), pick: go("wait", ["StartLearn"]), moved: stay("pick"), cancel: stay("off"), lockOn: go("off", [], "the lock holds Learn: it ends, nothing is mapped") },
    wait: {
      press: go("off", ["CancelLearn"]),
      hold: stay("wait"),
      pick: stay("wait"),
      moved: go("off", [], "mapped by the engine. The bar says what was mapped, for four seconds"),
      cancel: go("off", ["CancelLearn"]),
      lockOn: go("off", ["CancelLearn"], "the lock holds Learn: it ends, nothing is mapped"),
    },
  },
};

// ---- the Console layout

type SurfaceState = "playing" | "editing" | "locked";
type SurfaceEvent = "edit" | "done" | "lockOn" | "lockOff";

/** The Console layout: played, arranged, or locked while LIVE is on. */
export const surface: Machine<SurfaceState, SurfaceEvent> = {
  title: "Console layout",
  start: "playing",
  states: {
    playing: "Widgets play. 'Edit surface' is there",
    editing: "Widgets are arranged and do not play. Grid, handles and the drawer show. 'Done editing' is there",
    locked: "Widgets play. 'Edit surface' is off and says 'Locked while LIVE is on'",
  },
  events: {
    edit: "Edit surface",
    done: "Done editing",
    lockOn: "the lock comes into effect: LIVE on with Lock on",
    lockOff: "the lock ends: LIVE off, or Lock turned off",
  },
  table: {
    playing: { edit: stay("editing"), done: stay("playing"), lockOn: stay("locked"), lockOff: stay("playing") },
    editing: { edit: stay("editing"), done: stay("playing"), lockOn: go("locked", [], "an edit in progress ends. What was placed stays"), lockOff: stay("editing") },
    locked: { edit: stay("locked"), done: stay("locked"), lockOn: stay("locked"), lockOff: stay("playing") },
  },
};

// ---- Add lights

type AddState = "find" | "mode" | "address" | "flash";
type AddEvent = "pick" | "next" | "back" | "yes" | "no" | "startOver";

/** The guided add on Patch, in place. "Leave for now" hides it and keeps the step. */
export const addLights: Machine<AddState, AddEvent> = {
  title: "Add lights",
  start: "find",
  states: {
    find: "Step 1 of 4: find the light in the library",
    mode: "Step 2 of 4: pick its mode",
    address: "Step 3 of 4: a free address is proposed, with the switches to set",
    flash: "Step 4 of 4: the new light flashes. Is that this one?",
  },
  events: {
    pick: "a model in step 1, a mode in step 2",
    next: "Next",
    back: "Back",
    yes: "Yes, that is this one",
    no: "Nothing flashed",
    startOver: "Start over",
  },
  table: {
    find: { pick: stay("mode"), next: stay("find"), back: stay("find"), yes: stay("find"), no: stay("find"), startOver: stay("find") },
    mode: { pick: stay("mode"), next: stay("address"), back: stay("find"), yes: stay("mode"), no: stay("mode"), startOver: stay("find") },
    address: {
      pick: stay("address"),
      next: go("flash", ["Identify"], "off while the address clashes"),
      back: stay("mode"),
      yes: stay("address"),
      no: stay("address"),
      startOver: stay("find"),
    },
    flash: {
      pick: stay("flash"),
      next: stay("flash"),
      back: go("address", ["Identify"], "the flashing stops"),
      yes: go("find", ["AddFixture", "Identify"], "the light joins the patch and is selected. The flow closes"),
      no: go("address", ["Identify"], "with a hint: check the cable, the mode and the switches"),
      startOver: go("find", ["Identify"]),
    },
  },
};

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

export const MACHINES = { pad, playPad, blackout, tempo, indicator, learn, surface, addLights, drag, fader } as const;
export type MachineName = keyof typeof MACHINES;
