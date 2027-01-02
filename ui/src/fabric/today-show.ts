// The messages of today for the layout Show: the pages, their buttons and controls, the cue stacks, what plays, and the commands for each press. No widget of the layout knows a message.
import { batch, createComputed, createEffect, createMemo, createSignal, on, untrack } from "solid-js";
import { createStore, reconcile } from "solid-js/store";
import type { Engine, ShowEdits } from "../engine";
import { BASIC_COLOURS } from "../engine-api";
import type { Button, ButtonFunction, ChaseOrder, Command, GridCell, HeldPress, Press, PriorityLevel, Reply, Rgb, Speed, StackTiming, When } from "../engine-api";
import { shownValue, targetStep, type Target } from "../kit/machines";
import { FUNCTION_NAMES, functionName, pageNames } from "../mapping";
import { masterLevel, masterPercent, shownPage, stacksOf, type ExecuteControl, type KeptPage, type OverriddenStack, keptPage } from "../picture";
import { commandError } from "../refusals";
import { counted } from "../counted.ts";
import { nextFree, inTheWay, placed, regridded, type Size, type Spot } from "./page-grid";
import { holdLetters } from "./ahead";
import type { Fabric } from "./store";
import { ALL } from "./things";

type Control = ExecuteControl["control"];
/** The items by a number that each one has, so no part searches a list for each cue stack. */
const listsBy = <T,>(list: readonly T[], of: (each: T) => number | undefined): ReadonlyMap<number, readonly T[]> => {
  const by = new Map<number, T[]>();
  for (const each of list) {
    const key = of(each);
    if (key === undefined) continue;
    const known = by.get(key);
    if (known) known.push(each);
    else by.set(key, [each]);
  }
  return by;
};
const byStack = <T extends { stack: number }>(list: readonly T[]): ReadonlyMap<number, T> => new Map(list.map((each) => [each.stack, each]));
/** A place on a page: a button or a fader of a cue stack, or a control. A cue stack can have several, and each one works in its own way. */
export interface Cell extends Spot {
  /** The number of its page, from 1. */
  page: number;
  stack: number | undefined;
  control: Control | undefined;
  press: Press;
  held: HeldPress;
  playback: Button["playback"];
  start: When;
}
/** A cue stack with its settings. */
export interface Stack {
  id: number;
  name: string;
  /** How many cues it has. */
  cues: number;
  timing: StackTiming;
  order: ChaseOrder;
  speed: Speed;
  unit: "Seconds" | "Beats";
  fadeOut: number;
  priority: PriorityLevel;
  solo: string;
  /** The colour that he selected for it, for example on the controller. Undefined: the first colour of its light. */
  colour: Rgb | undefined;
  /** What the operator wrote about it. */
  note: string;
}
export interface Page {
  id: number;
  name: string;
  columns: number;
  rows: number;
}
/** A cue stack that plays. `waits`: it starts on its beat or its bar. `cue` is the active cue, from 1, and `nextIn` how many seconds or beats it still stays. `under`: it gives no light now, because this newer cue stack has all of its channels. */
export interface Running {
  id: number;
  waits: boolean;
  /** Its cue is still in its Fade in. */
  fades: boolean;
  nextIn?: number | undefined;
  under?: number | undefined;
  cue: number | undefined;
}
const isSameRun = (a: Running, b: Running) => a.waits === b.waits && a.fades === b.fades && a.cue === b.cue && a.nextIn === b.nextIn && a.under === b.under;
/** A song that gives light, with its cue stacks that sound now, the highest first, and after them those that are completely overridden. `runs`: it plays, else its light stands. */
export interface SongPlays {
  title: string;
  /** The deck of VirtualDJ that has it. */
  deck: number | undefined;
  /** `Master` at the master song. At another song its take, which does not play, for example `Take 2, off`. While the light of a song stays on, its take is not off. */
  mark: string | undefined;
  /** The level that the crossfader and the volume give its cues, in percent. */
  level: number;
  runs: boolean;
  /** `rule`: the rule of Auto-DJ that plays it, by its number in the engine. None for a cue of the song and for a recorded cue stack. */
  stacks: readonly { stack: number; rule?: number | undefined; overridden?: OverriddenStack | undefined }[];
  /** Other cue stacks have all channels of the song. */
  overridden: boolean;
  /** Its place in the Song list. */
  place: number;
  /** The song has no cue, no cue stack for its phases and nothing recorded. */
  noCues: boolean;
  /** Its light stays on because the song that plays has no cues. */
  staysOn: boolean;
}
/** What he selected: a cell of the page with something on it, a cue stack of the Library, or a free cell. `isNaming`: the name of a new cue stack is open on it. `played`: he played the button, and did not only select it. */
export type Chosen = { cell: number; played?: boolean } | { stack: number } | { page: number; at: GridCell; isNaming?: true };
/** 1 setting of a button that gets another value. Fader is a kind of button on the screen. */
export type ButtonSetting = { press: Press | "Fader" } | { held: HeldPress } | { start: When } | { columns: number } | { rows: number };
/** 1 setting of a cue stack that gets another value. */
export type Setting =
  | { timing: StackTiming } | { order: ChaseOrder } | { speed: Speed } | { unit: Stack["unit"] } | { fadeOut: number } | { priority: PriorityLevel } | { solo: string } | { colour: Rgb | null } | { note: string };

/** A control that he can put on a cell of the page. */
export interface Offered {
  name: string;
  control: Control;
}
type Source = Extract<Extract<ShowEdits[number], { Do: unknown }>["Do"], { Add: unknown }>["Add"]["what"];
/** What goes from the Library to the page. A source is a palette, a gobo or an FX: the engine makes a cue stack of it for the group `on`, or for each fixture that can show it. */
export type Added = { stack: number } | { control: Control } | { source: Source; name: string; on: string | null; fixtures: number[] };

export const isAt = (a: GridCell, b: GridCell) => a[0] === b[0] && a[1] === b[1];

const FULL = "Page: not enough space";
const refOf = (kind: "Cell" | "Page", id: number) => ({ kind, id });

const WIDE = 65535;
export const cssOf = ({ red, green, blue }: Rgb) => `rgb(${[red, green, blue].map((part) => (part * 100) / WIDE).join("% ")}%)`;

/** The command of a setting. */
function commandOf({ id: stack }: Stack, to: Exclude<Setting, { note: string }>): Command {
  if ("timing" in to) return { SetTiming: { stack, timing: to.timing } };
  if ("order" in to) return { SetChaseOrder: { stack, order: to.order } };
  if ("speed" in to) return { SetSpeed: { stack, speed: to.speed } };
  if ("unit" in to) return { SetTimeUnit: { stack, unit: to.unit } };
  if ("fadeOut" in to) return { SetFadeOut: { stack, seconds: to.fadeOut } };
  if ("priority" in to) return { SetPriorityLevel: { stack, priority: to.priority } };
  if ("colour" in to) return { SetStackColour: { stack, colour: to.colour } };
  return { SetSoloGroup: { stack, group: to.solo } };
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
      const why = commandError(await engine.command(command, engine.gesture()));
      step(key, { reply: sent, accepted: why === undefined, frame: frame() });
      desk.say(why);
    },
  };
}

const ALL_FILLED = "All these buttons: on the page";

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

  /** A new name. It answers why the engine refuses it, so the field of the name says it too. */
  const named = async (command: Command) => { const why = commandError(await engine.command(command)); desk.say(why); return why; };

  /** Changes things of the show: all edits or none, as 1 step of Undo. It answers what the edits made, or nothing when the engine refused them. */
  const change = async (edits: ShowEdits, refused?: (why: string) => void): Promise<Extract<Reply, { Made: unknown }>["Made"]["made"] | undefined> => {
    const reply = await engine.change(edits, engine.newStep());
    const why = commandError(reply);
    desk.say(why);
    if (why !== undefined) refused?.(why);
    return typeof reply === "object" && "Made" in reply ? reply.Made.made : undefined;
  };

  const cues = createMemo(() => picture()?.cues ?? []);
  /** A new picture comes with each frame. A list of buttons from them stays while they do not change, so that a press reaches its button. */
  const palettes = createMemo(() => picture()?.palettes ?? []);
  const cuesBy = createMemo(() => listsBy(cues(), ({ stack }) => stack));
  const cuesOf = (stack: number) => cuesBy().get(stack) ?? [];
  const settings = createMemo(() => { const now = picture(); return now && ([now.timings, now.chase_orders, now.speeds, now.time_units, now.fade_outs, now.priorities, now.solo_groups, now.colours] as const); }, undefined, { equals: (was, now) => was !== undefined && now !== undefined && was.every((each, at) => each === now[at]) });
  const [notes, setNotes] = createSignal<ReadonlyMap<number, string>>(new Map());
  engine.onThings(({ all, things }) => setNotes((before) => {
    if (!all && !things.some(({ is }) => "Stack" in is)) return before;
    const next = new Map(all ? [] : before);
    for (const { id, is } of things) if ("Stack" in is) next.set(id, is.Stack.note);
    return next;
  }));
  const [stored, setStored] = createStore<{ stacks: Stack[]; cells: Cell[] }>({ stacks: [], cells: [] });
  // Each cue stack and each cell stays the same object, so a drag or a picture on it goes on while another one changes.
  const buttons = createMemo(() => picture()?.buttons ?? []);
  const controls = createMemo(() => picture()?.controls ?? []);
  createComputed(() => setStored("cells", reconcile([
    ...buttons().map((button): Cell => ({ ...button, control: undefined })),
    ...controls().map((control): Cell => ({ ...control, stack: undefined, press: "Hybrid", held: "AtOnce", playback: "Button", start: "Now" })),
  ], { key: "id" })));
  createComputed(() => {
    const now = settings();
    const [timings, orders, speeds, units, fades, priorities, solos] = [byStack(now?.[0] ?? []), byStack(now?.[1] ?? []), byStack(now?.[2] ?? []), byStack(now?.[3] ?? []), byStack(now?.[4] ?? []), byStack(now?.[5] ?? []), byStack(now?.[6] ?? [])];
    const colours = byStack((now?.[7] ?? []).filter(({ set }) => set));
    setStored("stacks", reconcile(stacksOf(cues()).map(({ stack: id, name }): Stack => ({
      id, name, cues: cuesOf(id).length,
      timing: timings.get(id)?.timing ?? "Chase", order: orders.get(id)?.order ?? "Loop", speed: speeds.get(id)?.speed ?? "Normal", unit: units.get(id)?.unit ?? "Seconds",
      fadeOut: fades.get(id)?.seconds ?? 0, priority: priorities.get(id)?.priority ?? "Normal", solo: solos.get(id)?.group ?? "",
      colour: colours.get(id)?.colour,
      note: notes().get(id) ?? "",
    })), { key: "id" }));
  });
  const stacks = () => stored.stacks;
  const stacksById = createMemo<ReadonlyMap<number | undefined, Stack>>(() => new Map(stacks().map((stack) => [stack.id, stack])));
  const stackOf = (id: number | undefined) => stacksById().get(id);
  const cells = () => stored.cells;
  const cellsById = createMemo<ReadonlyMap<number | undefined, Cell>>(() => new Map(cells().map((cell) => [cell.id, cell])));
  const cellOf = (id: number | undefined) => cellsById().get(id);
  const cellsBy = createMemo(() => listsBy(cells(), ({ stack }) => stack));
  /** The places of a cue stack on all pages. */
  const placesOf = (stack: number) => cellsBy().get(stack) ?? [];

  const [kept, setKept] = createSignal<KeptPage>({ number: desk.firstPage });
  const known = createMemo(() => picture()?.pages ?? []);
  createComputed(() => setKept((before) => keptPage(before, known(), engine.ready())));
  const pages = createMemo<readonly Page[]>(() => { const names = pageNames(known()); return known().map(([columns, rows, id], at) => ({ id, columns, rows, name: names[at] ?? "" })); });
  /** The number of the page that shows, from 1. */
  const number = createMemo(() => shownPage(kept(), known()));
  const page = createMemo(() => pages()[number() - 1]);
  /** What is on the page that shows. */
  const here = createMemo(() => cells().filter((cell) => cell.page === number()));

  const plays = createMemo(() => picture()?.state.plays ?? []);
  const playsBy = createMemo(() => byStack(plays()));
  const covers = createMemo(() => picture()?.covered);
  /** What plays, the latest first, and each by its cue stack. Each cue stack stays the same object, and both stay the same, while nothing in them is other. */
  const ran = createMemo<{ list: readonly Running[]; by: ReadonlyMap<number, Running> }>((was) => {
    const covered = byStack(covers() ?? []);
    const by = new Map<number, Running>();
    const list = plays().map(({ stack, waits, cue, next_in, fades }): Running => {
      const next: Running = { id: stack, waits, fades, cue: cue ?? undefined, nextIn: next_in ?? undefined, under: covered.get(stack)?.under };
      const known = was.by.get(stack);
      const now = known && isSameRun(known, next) ? known : next;
      by.set(stack, now);
      return now;
    }).reverse();
    return list.length === was.list.length && list.every((each, at) => each === was.list[at]) ? was : { list, by };
  }, { list: [], by: new Map() });
  const running = () => ran().list;
  const runsOf = (id: number) => ran().by.get(id);
  const underBy = createMemo(() => listsBy(running(), ({ under }) => under));
  /** Whether the take of the song that plays has this cue stack on. */
  const inTake = (id: number) => (picture()?.song_stacks ?? []).some(({ stack: of, take }) => of === id && take !== null);
  /** The words of `SongPlays.mark` for the song at `place` of the Song list. */
  const markOf = (place: number, master: boolean, staysOn: boolean) => {
    if (master) return "Master";
    const take = !staysOn && picture()?.song_cues.find(({ song }) => song === picture()?.songs[place]?.hash)?.take;
    return take ? `${take}, off` : undefined;
  };
  /** The songs that give light, the one that plays first. */
  const songsPlay = createMemo<readonly SongPlays[]>(() => (picture()?.playing_songs ?? []).map(({ song, deck, master, level, runs, stays_on, no_cues, stacks, overridden }) => ({
    title: picture()?.songs[song]?.title ?? "", deck: deck ?? undefined, mark: markOf(song, master, stays_on), level: level ?? 100, runs, overridden, place: song,
    stacks: [...stacks.filter((each) => !each.overridden?.all), ...stacks.filter((each) => each.overridden?.all)], noCues: no_cues, staysOn: stays_on,
  })), [], { equals: (was, now) => JSON.stringify(was) === JSON.stringify(now) });
  const overridden = createMemo(() => byStack(picture()?.overridden ?? []));
  /** The words for who has the channels of a cue stack. `line` names the first one and counts the others, so that
   * a narrow row does not cut the name, and `all` names each one. Nothing when nobody has them. `place` is the
   * song that plays the cue stack. The same cue stack can play a second time, started by hand or by another song:
   * the line then says which, because the name alone is the name of its own row. */
  const saysOverridden = (now: OverriddenStack | undefined, place?: number) => {
    if (!now) return undefined;
    const word = now.all ? "Overridden" : "Partly overridden";
    const names = now.by.filter((by) => by !== now.stack).map((by) => (by === null ? "the Programmer" : stackOf(by)?.name ?? ""));
    if (now.by.includes(now.stack)) {
      const byHand = runsOf(now.stack) !== undefined;
      if (byHand && names.length === 0) return { line: `${word}: started by hand`, all: `${word}: started by hand` };
      const name = stackOf(now.stack)?.name ?? "";
      names.push(byHand ? `${name} started by hand` : songsPlay().find((song) => song.place !== place && song.stacks.some(({ stack }) => stack === now.stack))?.title ?? name);
    }
    const [first, ...others] = names;
    const says = (who: string) => `${word} by: ${who}`;
    return { line: says(others.length > 0 ? `${first} +${others.length}` : first!), all: says([first, ...others].join(", ")) };
  };
  /** Which cue stacks override this one now, of those that the operator started. */
  const overriddenBy = (id: number) => saysOverridden(overridden().get(id));
  const levels = createLevels(engine, desk);

  const [selected, setChosen] = createSignal<Chosen>();
  /** What he selected, while it is there. */
  const chosen = createMemo(() => { const now = selected(); return now && ("cell" in now ? cellOf(now.cell) : "stack" in now ? stackOf(now.stack) : now.page === page()?.id) ? now : undefined; });
  /** The button, the fader or the control that he selected. */
  const cell = createMemo(() => { const now = chosen(); return now && "cell" in now ? cellOf(now.cell) : undefined; });
  /** The cue stack that he selected: the one of the selected button, or one of the Library. */
  const stack = createMemo(() => { const now = chosen(); return stackOf(now && "stack" in now ? now.stack : cell()?.stack); });
  createEffect(on(chosen, () => { const now = stack(); if (now) void engine.selectStack(now.id); }));
  /** The cue stack that Go, Back and Stop work on: the one that he started or selected last, here or on a controller. */
  const target = createMemo(() => stackOf(picture()?.controller.go ?? undefined));
  /** The free cell that he selected. */
  const free = createMemo(() => { const now = chosen(); return now && "at" in now ? now.at : undefined; });
  const nameOf = ({ stack: id, control }: Pick<Cell, "stack" | "control">): string => {
    if (control === undefined) return stackOf(id)?.name ?? "";
    if (typeof control !== "object") return "Tap tempo";
    if ("Do" in control) return functionName(control.Do);
    if ("GroupMaster" in control) return `Master of ${control.GroupMaster.group}`;
    if ("XyPad" in control) return `XY pad of ${control.XyPad.group}`;
    return "Speed" in control ? `Speed of ${stackOf(control.Speed.stack)?.name ?? ""}` : `Colour palettes of ${control.ColourPalettes.group}`;
  };

  /** Selects a cell, and shows its page. */
  const chooseCell = ({ id, page: at }: Cell) => { setChosen({ cell: id }); const to = pages()[at - 1]; if (to && at !== number()) setKept({ id: to.id }); };
  /** Selects the button of the cue stack, on the page that shows if it has one there, else the cue stack alone. */
  const showStack = (id: number) => { const places = placesOf(id); const to = places.find((each) => each.page === number()) ?? places[0]; if (to) chooseCell(to); else setChosen({ stack: id }); };
  // A window that opens again selects the cue stack that Go works on: the one that he started or selected last.
  createComputed(on(createMemo(() => engine.ready() && picture() !== undefined), (opened) => { const now = opened && untrack(target); if (now && !untrack(selected)) showStack(now.id); }));
  /** The edits for the cells that are at another place in `spots`. */
  const moved = (spots: readonly Spot[]): ShowEdits => spots.flatMap(({ id, cell: at, columns, rows }) => { const was = cellOf(id); return was && isAt(was.cell, at) && was.columns === columns && was.rows === rows ? [] : [{ Set: { of: refOf("Cell", id), to: { cell: at, columns, rows } } }]; });
  /** Where the cells of the page go while he moves the cell `id` or changes its size. */
  const [trial, setTrial] = createSignal<{ id: number; spots: readonly Spot[] }>();
  /** Why the place or the size that he tries does not fit. */
  const [refused, setRefused] = createSignal<string>();
  /** Shows a cell of the page at another place, where the others make room, or in another size, which moves no other cell. */
  const tryPlace = (spot: Spot) => {
    const size = page() ?? { columns: 0, rows: 0 };
    const other = inTheWay(spot, here(), size);
    const spots = other ? undefined : placed(spot, here(), size);
    const why = other ? `In the way: ${nameOf(cellOf(other.id)!)} · Move it` : FULL;
    setRefused(spots ? undefined : why);
    if (spots) setTrial({ id: spot.id, spots });
    else desk.say(() => refused());
  };
  /** The cells stay where they are now. */
  const settle = async () => {
    const edits = moved(trial()?.spots ?? []);
    if (edits.length > 0) await change(edits);
    setTrial(undefined);
  };
  const place = (spot: Spot) => { tryPlace(spot); return settle(); };
  /** The first free place on the page, from the cell `from` on. */
  const freePlace = (need: Size, from?: GridCell) => { const now = page(); return now && nextFree(here(), now, need, from); };
  /** The engine says it, and it is asked again when the page, its cells, a cue or the rig changes. */
  const [fills, setFills] = createSignal<number>();
  const asked = [() => page()?.id, buttons, controls, cues, createMemo(() => picture()?.patch), createMemo(() => picture()?.groups)];
  let last = 0;
  createComputed(on(asked, () => {
    const [now, mine] = [untrack(page), ++last];
    if (now) void engine.fills(now.id).then((reply) => { if (mine === last) setFills(typeof reply === "object" && "Fills" in reply ? reply.Fills.buttons : undefined); });
  }));
  /** Makes a new cell with the edits for a place, on the cell `at` or on the next free one, and selects it. */
  const addCell = async (edits: (place: { page: number; cell: GridCell }) => ShowEdits, at = freePlace({ columns: 1, rows: 1 }), refused?: (why: string) => void) => {
    const now = page();
    if (!now) return undefined;
    if (!at) { desk.say("Page: full"); return undefined; }
    const made = await change(edits({ page: now.id, cell: at }), refused);
    const id = made?.at(-1)?.id;
    if (id !== undefined) setChosen({ cell: id });
    return id;
  };

  /** The buttons whose press went to the engine and did not come up. */
  const down = new Set<number>();
  const [isEditing, setEditing] = createSignal(false);
  /** The cell that he holds after Move: the next press on a cell puts it there. */
  const [moving, setMoving] = createSignal<Cell>();
  /** The cell on which the name of its cue stack is open. */
  const [naming, setNaming] = createSignal<number>();
  /** The page whose name is open on its tab. */
  const [namingPage, setNamingPage] = createSignal<number>();

  /** The names of the groups and the fixtures that a cue controls, also with what the cues before it set: up to 3, or 2 and how many more. A group stands for its fixtures, and a group with exactly the other fixtures stands for those. `noFixtures`: it controls only groups, and none of them has a fixture. `fixtures`: each fixture that it has values or FX for, and each fixture of its groups. */
  const controlledBy = (id: number, cue: number) => {
    const saved = cuesOf(id)[cue - 1];
    if (!saved) return { names: "", noFixtures: false, fixtures: [] };
    const has = saved.shows.fixtures;
    // A group with no fixtures is only in the cue itself.
    const held = (saved.cue.groups ?? []).map(({ group }) => group);
    const groups = [...new Set([...saved.groups.map((group) => desk.named([{ kind: "Group", id: group }])), ...held])];
    const inGroups = new Set([...saved.groups, ...desk.all("Group").filter(({ name }) => held.includes(name)).map((group) => group.id)].flatMap(desk.fixturesOf));
    const others = has.filter((fixture) => !inGroups.has(fixture));
    const same = others.length > 1 ? desk.all("Group").find(({ fixtures }) => fixtures.length === others.length && fixtures.every((fixture) => others.includes(fixture))) : undefined;
    const names = [...groups, ...(same ? [same.name] : others.map((fixture) => desk.named([{ kind: "Fixture", id: fixture }])))];
    const noFixtures = has.length === 0 && groups.length > 0 && groups.every((name) => desk.all("Group").find((group) => group.name === name)?.fixtures.length === 0);
    return { names: names.length < 4 ? names.join(", ") : `${names.slice(0, 2).join(", ")} and ${names.length - 2} more`, noFixtures, fixtures: [...new Set([...has, ...saved.groups.flatMap(desk.fixturesOf)])] };
  };

  return {
    controlledBy, showsOf: (id: number, cue: number) => cuesOf(id)[cue - 1]?.shows, stacks, stackOf, cues: (id: number) => cuesOf(id).map((each) => each.cue),
    cells, placesOf, here, tryPlace, settle, giveUp: () => { batch(() => { setTrial(undefined); setRefused(undefined); }); },
    /** The place of a cell now, also while he drags. */
    spotOf: (of: Cell): Spot => trial()?.spots.find(({ id }) => id === of.id) ?? of,
    isMoving: (id: number) => trial()?.id === id || moving()?.id === id,
    firstFree: () => freePlace({ columns: 1, rows: 1 }),
    nameOf, pages, page, number, running, runsOf, /** The cue stacks that wait under this one: it has all of their channels. */ waitsUnder: (id: number) => underBy().get(id) ?? [], inTake, songsPlay, stopSong: async (place: number) => desk.say(commandError(await engine.stopSong(place), "song")), stopInSong: async (place: number, stack: number) => desk.say(commandError(await engine.stopInSong(place, stack), "song")), openInSong: async (place: number) => { desk.say(commandError(await engine.openSong(place), "song")); desk.goTo("timeline"); }, overriddenBy, saysOverridden, chosen, stack, target, cell, free,
    isEditing, setEditing, moving, setMoving, naming, setNaming, namingPage, setNamingPage,
    showPage: (at: number) => { const to = pages()[at - 1]; if (to) batch(() => { setChosen(undefined); setKept({ id: to.id }); }); },
    /** The page that a press on the controller opened. */
    followPage: (id: number) => { if (id !== page()?.id) batch(() => { setChosen(undefined); setKept({ id }); }); },
    addPage: async () => {
      const drop = holdLetters();
      const id = (await change([{ Put: { new: 1, is: { Page: {} } } }]))?.[0]?.id;
      if (id === undefined) return drop();
      batch(() => { setChosen(undefined); setKept({ id }); setNamingPage(id); });
    },
    renamePage: (at: number, name: string) => named({ SetPageName: { page: at, name } }),
    removePage: () => send({ RemovePage: { page: number() } }),
    /** The buttons outside of the new size go to the nearest free cells. */
    setPageSize: async (columns: number, rows: number) => {
      const now = page();
      if (!now) return;
      const spots = regridded(here(), { columns, rows });
      if (!spots) return desk.say(`Page ${columns} x ${rows}: too small for the buttons`);
      const others = moved(spots);
      if ((await change([{ Set: { of: refOf("Page", now.id), to: { columns, rows } } }, ...others])) && others.length > 0) desk.say(`Moved: ${counted(others.length, "button")}`);
    },

    choose: setChosen,
    /** The name of a new cue stack is open on the selected free cell. */
    isNamingFree: () => { const now = chosen(); return now !== undefined && "at" in now && now.isNaming === true; },
    /** Selects a cue stack with its button: the one on this page, else the first one. */
    showStack,
    /** The press on the button goes down. The engine says what it does, with the settings of the button. A Flash leaves the selection as it is. `open` selects the button: at once, or when the caller says. */
    press: ({ id, press }: Cell, open: (select: () => void) => void = (select) => select()) => { down.add(id); if (press !== "Flash") open(() => setChosen({ cell: id, played: true })); void send({ PressCell: { cell: id } }); },
    /** Takes a press of a button back, because he drags the button to another place. `was`: what its cue stack played before the press. */
    takeBack: ({ id, press, stack }: Cell, was: Running | undefined) => {
      if (!down.delete(id) || stack === undefined) return;
      const before: Command = was === undefined ? { StopStack: { stack } } : was.cue === undefined ? { StartStack: { stack } } : { GoToCue: { stack, cue: was.cue } };
      void send({ ReleaseCell: { cell: id } }, ...(press === "Flash" ? [] : [before]));
    },
    release: (id: number) => { if (down.delete(id)) void send({ ReleaseCell: { cell: id } }); },
    /** Does a function of a button. The window has its own page and its own selected fixtures. */
    run: async (deed: ButtonFunction) => {
      if (deed === "NextPage" || deed === "PreviousPage") { const to = pages()[number() - 1 + (deed === "NextPage" ? 1 : -1)]; if (to) setKept({ id: to.id }); return; }
      if (typeof deed === "object") { desk.select("Group", [(desk.all("Group").find(({ name }) => name === deed.Group.group) ?? ALL).id]); return; }
      desk.say(commandError(await engine.doFunction(deed)));
    },
    /** The state of a function that stays on until a later press, as the engine has it. Undefined for each other function. */
    stateOf: (deed: ButtonFunction) => picture()?.controller.functions.find((each) => each.function === deed),
    /** The next cue starts, or the cue stack when it does not play. */
    go: ({ id }: Stack) => send({ Go: { stack: id } }),
    back: ({ id }: Stack) => send({ BackStack: { stack: id } }),
    stop: (id: number) => send({ StopStack: { stack: id } }),
    /** The level in percent. At 0 the engine stops the cue stack. */
    levelOf: (id: number) => levels.read(`stack ${id}`, masterPercent(playsBy().get(id)?.level ?? 0)),
    setLevel: (id: number, percent: number) => levels.set(`stack ${id}`, percent, { SetFader: { stack: id, level: masterLevel(percent) } }),
    masterOf: (group: string) => levels.read(`group ${group}`, masterPercent(picture()?.group_masters.find((each) => each.group === group)?.level ?? 255)),
    setMaster: (group: string, percent: number) => levels.set(`group ${group}`, percent, { SetGroupMaster: { group, level: masterLevel(percent) } }),

    /** Makes a cue stack with 1 empty cue and its button on the cell `at`, or on the next free one. */
    addStack: (name: string, at?: GridCell, refused?: (why: string) => void) => {
      const of = { New: 1 };
      return addCell((place) => [{ Put: { new: 1, is: { Stack: { name } } } }, { Put: { new: 2, is: { Cue: { stack: of } } } }, { Put: { new: 3, is: { Cell: { ...place, stack: of } } } }], at, refused);
    },
    set: (of: Stack, to: Setting) => ("note" in to ? change([{ Set: { of: { kind: "Stack", id: of.id }, to } }]) : send(commandOf(of, to))),
    /** Changes a button, and no other button of its cue stack. */
    setButton: async (of: Cell, to: ButtonSetting) => {
      if ("columns" in to || "rows" in to) return place({ ...of, ...to });
      const fields = "press" in to ? (to.press === "Fader" ? { playback: "Fader" } : { playback: "Button", press: to.press }) : to;
      await change([{ Set: { of: refOf("Cell", of.id), to: fields } }]);
    },
    /** The colours that he can select for a button: those of the colour palettes, else the basic colours. */
    tints: createMemo((): readonly { name: string; colour: Rgb }[] => { const now = palettes(); return now.length > 0 ? now.map(({ name, light, colour }) => ({ name, colour: light ?? colour })) : BASIC_COLOURS; }),
    rename: (id: number, name: string) => named({ SetName: { stack: id, name } }),
    /** What can go on the page beside the buttons: the tap of the tempo, a master for each group, and the speed of the selected cue stack. */
    offered: createMemo<readonly Offered[]>(() => { const now = stack(); return [
      { name: "Tap tempo", control: "TapTempo" },
      ...(picture()?.groups ?? []).map(({ name }): Offered => ({ name: `Master of ${name}`, control: { GroupMaster: { group: name } } })),
      ...(now ? [{ name: `Speed of ${now.name}`, control: { Speed: { stack: now.id } } }] : []),
      ...(Object.keys(FUNCTION_NAMES) as (keyof typeof FUNCTION_NAMES)[]).map((deed): Offered => ({ name: FUNCTION_NAMES[deed], control: { Do: deed } })),
    ]; }),
    /** Puts a thing of the Library on the cell `at`, or on the next free one. A cue stack that is on the page gets 1 more button. */
    add: (what: Added, at?: GridCell) => addCell((place) => ["source" in what ? { Do: { Add: { what: what.source, name: what.name, on: what.on, fixtures: what.fixtures, ...place } } } : { Put: { new: 1, is: { Cell: { ...place, ...what } } } }], at),
    /** The cue stack for a thing of the Library. It makes one with no button for a palette, a gobo or an FX when the show has none. */
    stackFor: async (what: Added) => {
      if ("stack" in what) return what.stack;
      return "source" in what ? (await change([{ Do: { Add: { what: what.source, name: what.name, on: what.on, fixtures: what.fixtures, page: null, cell: null } } }]))?.[0]?.id : undefined;
    },
    /** Why Fill the page adds nothing. */
    fillOff: () => (freePlace({ columns: 1, rows: 1 }) === undefined ? "Page: full" : fills() === 0 ? ALL_FILLED : undefined),
    /** How many buttons Fill the page adds, as the words under its name. */
    fillSays: () => { const many = fills(); return many ? `${many} ${many === 1 ? "button" : "buttons"}` : undefined; },
    /** Puts buttons for the fixtures of the show on the free cells of the page: colours, movements, some FX and gobos. */
    fill: async () => {
      const now = page();
      const made = now && (await change([{ Do: { Fill: { page: now.id } } }]));
      if (made) desk.say(made.length === 0 ? ALL_FILLED : undefined);
    },
    /** Puts a cell on another place of the page that shows. On its own page the others make room. From another page it goes only on a free cell, and he still holds it when the engine refuses. */
    move: async (of: Cell, to: GridCell) => {
      const now = page();
      if (of.page === number()) { setMoving(undefined); await place({ ...of, cell: to }); }
      else if (now && (await change([{ Set: { of: refOf("Cell", of.id), to: { page: now.id, cell: to } } }]))) { setMoving(undefined); setChosen({ cell: of.id }); }
    },
    /** Takes a button, a fader or a control off its page. The cue stack stays in the show. */
    remove: async (of: Cell) => { const name = nameOf(of); if ((await change([{ Remove: refOf("Cell", of.id) }])) && of.stack !== undefined) desk.say(`${name}: still in the Library`); },
    removeStack: (id: number) => send({ RemoveStack: { stack: id } }),
  };
}
export type Show = ReturnType<typeof createShow>;
