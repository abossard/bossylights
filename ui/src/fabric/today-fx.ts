// The messages of today for the layout FX: the scripts with their films, the FX of 1 cue, its light before it plays, and the command for each change. No widget of the layout knows a message.
import { createEffect, createMemo, createSignal, on, untrack } from "solid-js";
import type { Engine } from "../engine";
import { LIMITS, type Command, type Cue, type CueColour, type GridCell, type Reply } from "../engine-api";
import { shownValue, targetStep, type Target } from "../kit/machines";
import { stacksOf } from "../picture";
import { commandError } from "../refusals";
import type { Fabric } from "./store";
import { until } from "./today";

export type Fx = NonNullable<Cue["fx"]>[number];
export type FxChange = Extract<Command, { SetFx: unknown }>["SetFx"]["change"];
export type Script = Extract<Fx["kind"], { Script: unknown }>["Script"];
export type Move = Extract<Fx["kind"], { Move: unknown }>["Move"];
/** A script as the script folders have it. */
export type ScriptFile = Extract<Reply, { FxScripts: unknown }>["FxScripts"]["scripts"][number];
/** What an FX draws, as the library shows it. */
export type Pattern = { script: ScriptFile } | { shape: Move["shape"] } | "One colour";
/** What a script draws to an example of music: red, green and blue of each cell of each picture. */
export interface Film { columns: number; rows: number; rate: number; pictures: Uint8Array }

/** The movements, by their names on the screen. */
export const MOVEMENTS: Record<string, Move["shape"]> = { Circle: "Circle", Eight: "Eight", Line: "Line", "Line 2": "Line2", Diamond: "Diamond", Square: "Square", "Square choppy": "SquareChoppy", "Square true": "SquareTrue", Leaf: "Leaf" };
export const nameOfPattern = (pattern: Pattern) => (pattern === "One colour" ? pattern : "script" in pattern ? pattern.script.name : Object.keys(MOVEMENTS).find((name) => MOVEMENTS[name] === pattern.shape)!);

const changeTo = (pattern: Pattern): FxChange => (pattern === "One colour" ? "OneColour" : "script" in pattern ? { Script: pattern.script.file } : { Shape: pattern.shape });
/** All changes that make a new FX the same as this one. */
function changesOf({ kind, speed, size }: Fx): FxChange[] {
  const both: FxChange[] = [{ Speed: speed }, { Size: size }];
  if ("Colour" in kind) return [{ Colour: kind.Colour }, ...both];
  if ("Move" in kind) { const { shape, width, height, turn, spread } = kind.Move; return [{ Shape: shape }, { Width: width }, { Height: height }, { Turn: turn }, { Spread: spread }, ...both]; }
  const { file, colours, settings, turn, mirror: { blend, ...mirror }, on_beat, white, gives, join } = kind.Script;
  return [
    { Script: file }, ...colours.map((colour, at): FxChange => ({ ScriptColour: { at: at + 1, colour } })), ...Object.entries(settings).map(([name, value]): FxChange => ({ Setting: { name, value } })),
    { ScriptTurn: turn }, { Mirror: mirror }, { Blend: blend }, ...(on_beat ? [{ OnBeat: on_beat.effect }, { BeatParts: on_beat.selection }, { Along: on_beat.along }] satisfies FxChange[] : []), { White: white }, { Gives: gives }, { Join: join }, ...both,
  ];
}

/** Asks for the films one after the other, and each one 1 time. */
function createFilms(engine: Engine) {
  const films = new Map<string, Promise<Film | undefined>>();
  let last: Promise<unknown> = Promise.resolve();
  const ask = async (file: string): Promise<Film | undefined> => {
    const bytes = await engine.fxFilm(file);
    const [columns, rows, rate] = bytes ?? [];
    return bytes && columns && rows && rate ? { columns, rows, rate, pictures: bytes.subarray(3) } : undefined;
  };
  return (file: string) => {
    const known = films.get(file);
    if (known) return known;
    const film = last.then(() => ask(file)).catch(() => undefined);
    films.set(file, film);
    last = film;
    return film;
  };
}

export function createFx(engine: Engine, desk: Fabric) {
  const { picture } = engine;
  const [scripts, setScripts] = createSignal<readonly ScriptFile[]>([]);
  createEffect(() => {
    if (engine.ready()) void engine.fxScripts().then((reply) => typeof reply === "object" && "FxScripts" in reply && setScripts(reply.FxScripts.scripts));
  });

  /** Sends the commands of 1 press, which are 1 step of Undo, and stops at the first one that the engine refuses. It says why, and answers whether the engine took all of them. */
  const send = async (commands: readonly Command[], step = engine.newStep()) => {
    for (const command of commands) {
      const why = commandError(await engine.command(command, step), undefined, { picture: untrack(picture) });
      if (why !== undefined) { desk.say(why); return false; }
    }
    return true;
  };

  const all = createMemo(() => picture()?.cues ?? []);
  const stacks = createMemo(() => stacksOf(all()).map(({ stack: id, name }) => ({ id, name })));
  const cuesOf = (id: number) => all().filter(({ stack }) => stack === id);
  const [chosen, setChosen] = createSignal<{ stack: number; cue: number }>();
  /** The cue whose FX the layout shows, while it is there. */
  const place = createMemo(() => { const now = chosen(); return now && now.cue <= cuesOf(now.stack).length ? now : undefined; }, undefined, { equals: (was, now) => was?.stack === now?.stack && was?.cue === now?.cue });
  const cue = createMemo<Cue | undefined>(() => { const now = place(); const row = now && cuesOf(now.stack)[now.cue - 1]; return row && "cue" in row ? row.cue : undefined; });
  const nameOf = (id: number | undefined) => stacks().find((stack) => stack.id === id)?.name;
  const layers = createMemo<readonly Fx[]>(() => cue()?.fx ?? []);
  const [layer, setLayer] = createSignal(1);
  /** The number of the selected layer, from 1 for the lowest. 0: the cue has none. */
  const at = createMemo(() => Math.min(layer(), layers().length));
  const fx = createMemo(() => layers()[at() - 1]);
  createEffect(on(place, () => setLayer(LIMITS.fx_of_a_cue), { defer: true }));

  const groups = createMemo(() => picture()?.groups ?? []);
  const [wanted, setWanted] = createSignal<string>();
  /** The group of the selected FX, else the one that he selected for the next FX. */
  const group = createMemo(() => fx()?.group ?? groups().find(({ name }) => name === wanted())?.name ?? groups()[0]?.name);
  /** The next press in the library adds a layer. */
  const [isAdding, setAdding] = createSignal(false);

  const inCue = () => place()!;
  const patternOf = ({ kind }: Fx): Pattern | undefined => {
    if ("Colour" in kind) return "One colour";
    if ("Move" in kind) return { shape: kind.Move.shape };
    const script = scripts().find(({ file }) => file === kind.Script.file);
    return script && { script };
  };

  /** The first cell of a page with no button and no control. */
  const freeCell = (): { page: number; cell: GridCell } | undefined => {
    const { pages = [], buttons = [], controls = [] } = picture() ?? {};
    for (const [index, [columns, rows]] of pages.entries()) {
      const page = index + 1;
      const isTaken = (column: number, row: number) => controls.some((each) => each.page === page && each.cell[0] === column && each.cell[1] === row)
        || buttons.some((each) => each.page === page && column >= each.cell[0] && column < each.cell[0] + each.columns && row >= each.cell[1] && row < each.cell[1] + each.rows);
      for (let row = 1; row <= rows; row++) for (let column = 1; column <= columns; column++) if (!isTaken(column, row)) return { page, cell: [column, row] };
    }
    return undefined;
  };
  /** Makes a cue stack with 1 cue, and its FX go there from now on. */
  const addStack = async (name: string, step = engine.newStep()) => {
    const free = freeCell();
    if (!free) { desk.say("No page has a free cell. Add a page in the layout Show"); return false; }
    const before = new Set(untrack(stacks).map(({ id }) => id));
    if (!(await send([{ AddStack: { ...free, name } }], step))) return false;
    const made = () => stacks().find(({ id }) => !before.has(id));
    // The reply can come before the picture with the cue stack.
    await until(() => !engine.ready() || made() !== undefined);
    const stack = untrack(made);
    if (stack) setChosen({ stack: stack.id, cue: 1 });
    return stack !== undefined;
  };

  const [targets, setTargets] = createSignal<ReadonlyMap<string, Target<number>>>(new Map());
  const frame = () => picture()?.state.frame;
  /** The value of a fader: what the hand set, until the picture has it. */
  const shown = (key: string, reported: number) => { const target = targets().get(key); return target ? shownValue(targetStep(target, { picture: frame() }), reported) : reported; };
  const target = (key: string, event: Parameters<typeof targetStep<number>>[1]) => { const next = targetStep(untrack(targets).get(key) ?? { sent: 0 }, event); setTargets((before) => new Map(before).set(key, next)); return next; };
  /** The step of Undo of the drag of now. */
  let drag = engine.newStep();

  const plays = createMemo(() => { const now = place(); return now && picture()?.state.plays.find(({ stack }) => stack === now.stack); });
  const answer = desk.watch(() => { const now = place(); return now && { light: { Cue: now }, at: "Now" }; });
  const light = createMemo(() => { const now = answer(); return place() && now && "Light" in now ? now.Light.at[0] : undefined; });

  return {
    scripts, film: createFilms(engine), stacks, cuesOf, place, choose: (stack: number, cue: number) => setChosen({ stack, cue }), nameOf, cue, layers, at, setLayer, fx, patternOf, groups, group, isAdding, setAdding,
    palettes: createMemo(() => picture()?.palettes ?? []),
    /** The light of the cue now, as if nothing else plays. */
    light,
    isOnStage: () => plays() !== undefined,
    /** The FX gets this pattern, or a new layer with it when he adds one. With no cue, a new cue stack gets the FX. */
    pick: async (pattern: Pattern, isNew = isAdding()) => {
      const of = group();
      if (of === undefined) return desk.say("An FX runs over a group. Make a group in the layout Patch first");
      const step = engine.newStep();
      if (!place() && !(await addStack(nameOfPattern(pattern), step))) return;
      if (cue()?.refers_to !== undefined) return desk.say("This cue plays another cue stack, so it has no FX of its own");
      const isFirst = layers().length === 0;
      const to = isNew || isFirst ? layers().length + 1 : at();
      const took = await send([...(isNew || isFirst ? [{ AddFx: { ...inCue(), group: of } }] : []), { SetFx: { ...inCue(), at: to, change: changeTo(pattern) } }], step);
      if (took) { setLayer(to); setAdding(false); }
    },
    set: (change: FxChange, layer = at()) => send([{ SetFx: { ...inCue(), at: layer, change } }]),
    /** A new drag, which is 1 step of Undo. */
    grab: () => { drag = engine.newStep(); },
    shown: (key: string, reported: number, layer = at()) => shown(`${layer} ${key}`, reported),
    slide: async (key: string, value: number, change: FxChange, layer = at()) => {
      const name = `${layer} ${key}`;
      const { sent } = target(name, { send: value });
      const accepted = await send([{ SetFx: { ...inCue(), at: layer, change } }], drag);
      target(name, { reply: sent, accepted, frame: frame() });
    },
    remove: () => send([{ RemoveFx: { ...inCue(), at: at() } }]),
    move: async (from: number, to: number) => { if (from !== to && (await send([{ MoveFx: { ...inCue(), at: from, to } }]))) setLayer(to); },
    /** The selected FX runs over another group. The engine has no change for it, so a new FX with the same settings takes the place of the old one. */
    setGroup: async (name: string) => {
      const now = fx();
      if (!now) return void setWanted(name);
      const [from, last] = [at(), layers().length];
      await send([{ RemoveFx: { ...inCue(), at: from } }, { AddFx: { ...inCue(), group: name } }, ...changesOf(now).map((change): Command => ({ SetFx: { ...inCue(), at: last, change } })), ...(from === last ? [] : [{ MoveFx: { ...inCue(), at: last, to: from } }])]);
    },
    /** The group gets this number of columns or rows, and its fixtures fill the rows in their order. */
    setGrid: (to: { columns: number } | { rows: number }) => {
      const now = groups().find(({ name }) => name === group());
      if (!now) return undefined;
      const { name, members } = now;
      const columns = "columns" in to ? Math.min(to.columns, members.length) : Math.ceil(members.length / to.rows);
      const rows = Math.ceil(members.length / columns);
      // The group is 1 row again first, so each cell below it is free.
      return send([
        { SetGroup: { name, members } }, { SetGroupGrid: { name, columns: null, rows } },
        ...members.flatMap((member, at): Command[] => (at < columns ? [] : [{ MoveInGroup: { name, member, cell: [(at % columns) + 1, Math.floor(at / columns) + 1] } }])),
        { SetGroupGrid: { name, columns, rows: null } },
      ]);
    },
    addStack: () => addStack("FX"),
    addCue: async () => { const { stack } = inCue(); const next = cuesOf(stack).length + 1; if (await send([{ AddCue: { stack, cue: next } }])) setChosen({ stack, cue: next }); },
    rename: (name: string) => send([{ SetName: { stack: inCue().stack, name } }]),
    /** Plays the cue stack, or stops it. */
    toStage: (isOn: boolean) => { const { stack } = inCue(); return send([isOn ? { StartStack: { stack } } : { StopStack: { stack } }]); },
  };
}
export type FxDesk = ReturnType<typeof createFx>;

export const cssOf = ({ red, green, blue }: CueColour) => `rgb(${red}% ${green}% ${blue}%)`;
