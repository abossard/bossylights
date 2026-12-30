// The messages of today for the layout Show: the pages, their buttons and controls, the cue stacks, what plays, and the commands for each press. No widget of the layout knows a message.
import { batch, createComputed, createMemo, createSignal } from "solid-js";
import { createStore, reconcile } from "solid-js/store";
import type { Engine } from "../engine";
import type { Button, ChaseOrder, Command, GridCell, HeldPress, Press, PriorityLevel, Speed, StackTiming, When } from "../engine-api";
import { shownValue, targetStep, type Target } from "../kit/machines";
import { pageNames } from "../mapping";
import { masterLevel, masterPercent, shownPage, stacksOf, type ExecuteControl, type KeptPage, keptPage } from "../picture";
import { commandError } from "../refusals";
import type { Fabric } from "./store";

/** A cue stack with its settings and its button. */
export interface Stack {
  id: number;
  name: string;
  /** How many cues it has. */
  cues: number;
  button: Omit<Button, "stack"> | undefined;
  timing: StackTiming;
  order: ChaseOrder;
  speed: Speed;
  unit: "Seconds" | "Beats";
  fadeOut: number;
  priority: PriorityLevel;
  solo: string;
}
export interface Page {
  id: number;
  name: string;
  columns: number;
  rows: number;
}
/** A cue stack that plays. `waits`: it starts on its beat or its bar. `cue` is the active cue, from 1. */
export interface Running {
  id: number;
  waits: boolean;
  cue: number | undefined;
}
/** What he selected: a cue stack, or a cell of the page with a control or with nothing. `played`: he played the cue stack, and did not only select it. */
export type Chosen = { stack: number; played?: boolean } | { page: number; cell: GridCell };
/** 1 setting of a cue stack or of its button that gets another value. */
export type Setting =
  | { press: Press | "Fader" } | { held: HeldPress } | { start: When } | { columns: number } | { rows: number }
  | { timing: StackTiming } | { order: ChaseOrder } | { speed: Speed } | { unit: Stack["unit"] } | { fadeOut: number } | { priority: PriorityLevel } | { solo: string };

/** A control that he can put on a cell of the page. */
export interface Offered {
  name: string;
  control: ExecuteControl["control"];
}

export const isAt = (a: GridCell, b: GridCell) => a[0] === b[0] && a[1] === b[1];

/** The commands of a setting. Fader is a kind of button on the screen, and in the engine it is the control of the cue stack. */
function commandsOf({ id: stack, button }: Stack, to: Setting): Command[] {
  if ("press" in to) {
    if (to.press === "Fader") return [{ SetPlayback: { stack, playback: "Fader" } }];
    return [...(button?.playback === "Fader" ? [{ SetPlayback: { stack, playback: "Button" as const } }] : []), { SetButtonPress: { stack, press: to.press } }];
  }
  if ("held" in to) return [{ SetHeldPress: { stack, held: to.held } }];
  if ("start" in to) return [{ SetButtonStart: { stack, start: to.start } }];
  if ("columns" in to) return [{ SetButtonSize: { stack, columns: to.columns, rows: null } }];
  if ("rows" in to) return [{ SetButtonSize: { stack, columns: null, rows: to.rows } }];
  if ("timing" in to) return [{ SetTiming: { stack, timing: to.timing } }];
  if ("order" in to) return [{ SetChaseOrder: { stack, order: to.order } }];
  if ("speed" in to) return [{ SetSpeed: { stack, speed: to.speed } }];
  if ("unit" in to) return [{ SetTimeUnit: { stack, unit: to.unit } }];
  if ("fadeOut" in to) return [{ SetFadeOut: { stack, seconds: to.fadeOut } }];
  if ("priority" in to) return [{ SetPriorityLevel: { stack, priority: to.priority } }];
  return [{ SetSoloGroup: { stack, group: to.solo } }];
}

/** The levels that he sets with faders: each one shows the value of the hand until the picture has it. */
function createLevels(engine: Engine, desk: Fabric) {
  const [targets, setTargets] = createSignal<ReadonlyMap<string, Target<number>>>(new Map());
  const frame = () => engine.picture()?.state.frame;
  const step = (key: string, event: Parameters<typeof targetStep<number>>[1]) => {
    const next = targetStep(targets().get(key) ?? { sent: 0 }, event);
    setTargets((before) => new Map(before).set(key, next));
    return next;
  };
  return {
    read: (key: string, reported: number) => { const target = targets().get(key); return target ? shownValue(targetStep(target, { picture: frame() }), reported) : reported; },
    set: async (key: string, percent: number, command: Command) => {
      const { sent } = step(key, { send: percent });
      const why = commandError(await engine.command(command));
      step(key, { reply: sent, accepted: why === undefined, frame: frame() });
      desk.say(why);
    },
  };
}

export function createShow(engine: Engine, desk: Fabric) {
  const { picture } = engine;
  /** Sends the commands of 1 press: they are 1 step of Undo. It answers whether the engine took all of them. */
  const send = async (...commands: Command[]) => {
    const step = engine.newStep();
    const replies = await Promise.all(commands.map((command) => engine.command(command, step)));
    const why = replies.map((reply) => commandError(reply)).find((each) => each !== undefined);
    desk.say(why);
    return why === undefined;
  };

  const cues = createMemo(() => picture()?.cues ?? []);
  const buttons = createMemo(() => picture()?.buttons ?? []);
  const settings = createMemo(() => { const now = picture(); return now && ([now.timings, now.chase_orders, now.speeds, now.time_units, now.fade_outs, now.priorities, now.solo_groups] as const); }, undefined, { equals: (was, now) => was !== undefined && now !== undefined && was.every((each, at) => each === now[at]) });
  const [stored, setStored] = createStore<{ stacks: Stack[] }>({ stacks: [] });
  // Each cue stack stays the same object, so a drag or a picture on it goes on while another one changes.
  createComputed(() => {
    const [timings, orders, speeds, units, fades, priorities, solos] = settings() ?? [[], [], [], [], [], [], []];
    const of = <T extends { stack: number }>(list: readonly T[], id: number) => list.find(({ stack }) => stack === id);
    setStored("stacks", reconcile(stacksOf(cues()).map(({ stack: id, name }): Stack => ({
      id, name, cues: cues().filter(({ stack }) => stack === id).length, button: of(buttons(), id),
      timing: of(timings, id)?.timing ?? "Chase", order: of(orders, id)?.order ?? "Loop", speed: of(speeds, id)?.speed ?? "Normal", unit: of(units, id)?.unit ?? "Seconds",
      fadeOut: of(fades, id)?.seconds ?? 0, priority: of(priorities, id)?.priority ?? "Normal", solo: of(solos, id)?.group ?? "",
    })), { key: "id" }));
  });
  const stacks = () => stored.stacks;
  const stackOf = (id: number | undefined) => stacks().find((stack) => stack.id === id);

  const [kept, setKept] = createSignal<KeptPage>({ number: 1 });
  const known = createMemo(() => picture()?.pages ?? []);
  createComputed(() => setKept((before) => keptPage(before, known(), engine.ready())));
  const pages = createMemo<readonly Page[]>(() => { const names = pageNames(known()); return known().map(([columns, rows, id], at) => ({ id, columns, rows, name: names[at] ?? "" })); });
  /** The number of the page that shows, from 1. */
  const number = createMemo(() => shownPage(kept(), known()));
  const page = createMemo(() => pages()[number() - 1]);
  const controls = createMemo(() => (picture()?.controls ?? []).filter((each) => each.page === number()));

  const plays = createMemo(() => picture()?.state.plays ?? []);
  const running = createMemo<readonly Running[]>(() => plays().map(({ stack, waits, rows }) => ({ id: stack, waits, cue: rows[0]?.cue })).reverse(), [], { equals: (was, now) => JSON.stringify(was) === JSON.stringify(now) });
  const runsOf = (id: number) => running().find((each) => each.id === id);
  const levels = createLevels(engine, desk);

  const [selected, setChosen] = createSignal<Chosen>();
  /** What he selected, while it is there. */
  const chosen = createMemo(() => { const now = selected(); return now && ("stack" in now ? stackOf(now.stack) : now.page === page()?.id) ? now : undefined; });
  const stack = createMemo(() => { const now = chosen(); return now && "stack" in now ? stackOf(now.stack) : undefined; });
  /** The free cell or the control that he selected. */
  const cell = createMemo(() => { const now = chosen(); return now && "cell" in now ? now.cell : undefined; });
  const controlAt = (at: GridCell): ExecuteControl | undefined => controls().find((each) => isAt(each.cell, at));
  const stackAt = (at: GridCell) => stacks().find(({ button }) => button?.page === number() && isAt(button.cell, at));

  /** The cue stacks from before he added one: the new one is selected as soon as the picture has it. */
  const [before, setBefore] = createSignal<ReadonlySet<number>>();
  createComputed(() => {
    const made = before() && stacks().find(({ id }) => !before()!.has(id));
    if (made) batch(() => { setBefore(undefined); setChosen({ stack: made.id }); });
  });

  /** The buttons whose press went to the engine and did not come up. */
  const down = new Set<number>();
  const [isEditing, setEditing] = createSignal(false);
  /** The cue stack that he holds after Move: the next press on a cell puts it there. */
  const [moving, setMoving] = createSignal<number>();
  /** The cue stack whose name is open on its button. */
  const [naming, setNaming] = createSignal<number>();

  return {
    stacks, stackOf, cues: (id: number) => cues().filter((each) => each.stack === id).map((each) => each.cue),
    pages, page, number, controls, controlAt, stackAt, running, runsOf, chosen, stack, cell,
    isEditing, setEditing, moving, setMoving, naming, setNaming,
    showPage: (at: number) => { const to = pages()[at - 1]; if (to) setKept({ id: to.id }); },
    addPage: async () => { const above = Math.max(0, ...pages().map(({ id }) => id)); if (await send("AddPage")) setKept((now) => ("id" in now ? { ...now, above } : now)); },
    renamePage: (name: string) => send({ SetPageName: { page: number(), name } }),
    removePage: () => send({ RemovePage: { page: number() } }),
    setPageSize: (columns: number, rows: number) => send({ SetPageSize: { page: number(), columns, rows } }),

    choose: (next: Chosen | undefined) => { setChosen(next); if (next && "stack" in next) { const at = stackOf(next.stack)?.button?.page; const to = at !== undefined && pages()[at - 1]; if (to && at !== number() && !next.played) setKept({ id: to.id }); } },
    /** The press on the button goes down. The engine says what it does, with the settings of the button. */
    press: (id: number) => { down.add(id); setChosen({ stack: id, played: true }); void send({ PressButton: { stack: id } }); },
    release: (id: number) => { if (down.delete(id)) void send({ ReleaseButton: { stack: id } }); },
    /** With cue timing the next cue starts. A cue stack with chase timing starts. */
    go: ({ id, timing }: Stack) => send(timing === "Cue" ? { Go: { stack: id } } : { StartStack: { stack: id } }),
    back: ({ id }: Stack) => { const play = plays().find((each) => each.stack === id); return play && send({ Back: { play: play.play } }); },
    stop: (id: number) => send({ StopStack: { stack: id } }),
    /** The level in percent. At 0 the engine stops the cue stack. */
    levelOf: (id: number) => levels.read(`stack ${id}`, masterPercent(plays().find((each) => each.stack === id)?.level ?? 0)),
    setLevel: (id: number, percent: number) => levels.set(`stack ${id}`, percent, { SetFader: { stack: id, level: masterLevel(percent) } }),
    masterOf: (group: string) => levels.read(`group ${group}`, masterPercent(picture()?.group_masters.find((each) => each.group === group)?.level ?? 255)),
    setMaster: (group: string, percent: number) => levels.set(`group ${group}`, percent, { SetGroupMaster: { group, level: masterLevel(percent) } }),

    addStack: async (at: GridCell, name: string) => {
      setBefore(new Set(stacks().map(({ id }) => id)));
      if (!(await send({ AddStack: { page: number(), cell: at, name } }))) setBefore(undefined);
    },
    set: (of: Stack, to: Setting) => send(...commandsOf(of, to)),
    rename: (id: number, name: string) => send({ SetName: { stack: id, name } }),
    /** What can go on the page beside the buttons: the tap of the tempo, a master for each group, and the speed of the selected cue stack. */
    offered: createMemo<readonly Offered[]>(() => { const now = stack(); return [
      { name: "Tap tempo", control: "TapTempo" },
      ...(picture()?.groups ?? []).map(({ name }): Offered => ({ name: `Master of ${name}`, control: { GroupMaster: { group: name } } })),
      ...(now ? [{ name: `Speed of ${now.name}`, control: { Speed: { stack: now.id } } }] : []),
    ]; }),
    move: async (id: number, to: GridCell) => { setMoving(undefined); if (await send({ MoveButton: { stack: id, page: number(), cell: to } })) setChosen({ stack: id }); },
    remove: (id: number) => send({ RemoveStack: { stack: id } }),
    putControl: (at: GridCell, control: ExecuteControl["control"]) => send({ PutControl: { page: number(), cell: at, control } }),
    removeControl: (at: GridCell) => send({ RemoveControl: { page: number(), cell: at } }),
  };
}
export type Show = ReturnType<typeof createShow>;
