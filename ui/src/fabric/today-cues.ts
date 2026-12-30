// The messages for the widgets Cue stack, Programmer values and Palettes. The cues come as things with their ids, and each edit of a cue goes by its id. No widget of them knows a message.
import { batch, createComputed, createEffect, createMemo, createSignal, on, untrack } from "solid-js";
import { createStore, reconcile } from "solid-js/store";
import type { Engine, ShowEdits, ShowThings } from "../engine";
import type { Command, HeldLight, Rgb } from "../engine-api";
import { commandError } from "../refusals";
import { NOTHING, pressed, type How, type Selection } from "./selection";
import type { Fabric } from "./store";
import { freeName, type PercentColour, type Ref } from "./things";
import { memberOf, until } from "./today";
import { createShow } from "./today-show";
import { takerOf } from "./today-values";

type CueRecord = Extract<ShowThings["things"][number]["is"], { Cue: unknown }>["Cue"];
/** A cue of the open cue stack. `number` is its place, from 1. `hold`: the wait time before the next cue. */
export interface Cue {
  id: number;
  number: number;
  name: string;
  fadeIn: number;
  hold: number;
}
const refOf = (id: number) => ({ kind: "Cue" as const, id });

/** The cues of the open cue stack, which is the one that is selected in the layout Show too. */
export function createCues(engine: Engine, desk: Fabric) {
  const show = desk.part(createShow);
  const [records, setRecords] = createSignal<ReadonlyMap<number, CueRecord>>(new Map());
  const [order, setOrder] = createSignal<readonly number[]>([]);
  engine.onThings(({ all, things, order: now, removed }) => batch(() => {
    setRecords((before) => {
      const next = new Map(all ? [] : before);
      for (const { kind, id } of removed) if (kind === "Cue") next.delete(id);
      for (const { id, is } of things) if ("Cue" in is) next.set(id, is.Cue);
      return next;
    });
    if (all || now.Cue) setOrder(now.Cue ?? []);
  }));

  const stack = show.stack;
  const id = createMemo(() => stack()?.id);
  const [stored, setStored] = createStore<{ cues: Cue[] }>({ cues: [] });
  createComputed(() => setStored("cues", reconcile(order()
    .flatMap((each) => { const record = records().get(each); return record && record.stack === id() ? [{ id: each, record }] : []; })
    .map(({ id: each, record: { name, fade_in, hold } }, at): Cue => ({ id: each, number: at + 1, name, fadeIn: fade_in, hold })), { key: "id" })));
  const cues = () => stored.cues;
  const ids = () => cues().map((cue) => cue.id);
  /** The cue that shows now, when the engine says it: a cue stack with chase timing has none. */
  const active = createMemo(() => { const number = show.runsOf(id() ?? 0)?.cue; return cues().find((cue) => cue.number === number)?.id; });

  const [selection, setSelection] = createSignal<Selection>(NOTHING);
  const picked = createMemo(() => cues().filter((cue) => selection().ids.includes(cue.id)));
  /** The cue whose name is open, or the open cue stack. */
  const [naming, setNaming] = createSignal<number | "stack">();
  /** The cue whose light the Rig shows in place of the output. */
  const [previewed, setPreviewed] = createSignal<number>();
  const preview = createMemo(() => { const cue = cues().find((each) => each.id === previewed()); return cue && cue.id !== active() ? cue : undefined; });
  const held = createMemo(() => (previewed() === undefined ? "" : JSON.stringify([desk.targets(), engine.picture()?.lights, engine.picture()?.programmer.groups])));
  // He works with the light of the stage again, so the Rig shows it.
  createEffect(on(held, (_, before) => { if (before) setPreviewed(undefined); }));

  const say = (reply: Awaited<ReturnType<Engine["command"]>>) => { const why = commandError(reply); desk.say(why); return why === undefined; };
  const change = async (edits: ShowEdits, step?: number) => {
    const reply = await engine.change(edits, step);
    return say(reply) ? (typeof reply === "object" && "Made" in reply ? reply.Made.made : []) : undefined;
  };
  const set = (of: readonly Cue[], to: Record<string, unknown>) => change(of.map((cue) => ({ Set: { of: refOf(cue.id), to } })));
  /** The new cue is selected, and its name is open. */
  const open = (cue: number) => batch(() => { setSelection({ ids: [cue], from: cue }); setPreviewed(undefined); setNaming(cue); });
  /** Does what makes 1 cue, and waits for the cue. */
  const added = async (does: () => ReturnType<Engine["command"]>) => {
    const before = new Set(untrack(order));
    if (!say(await does())) return undefined;
    const made = () => order().find((each) => !before.has(each));
    await until(() => !engine.ready() || made() !== undefined);
    return untrack(made);
  };
  /** The values of the programmer become a cue of the cue stack: after its last cue. */
  const recordInto = (into: number, step: number) => added(() => engine.command({ RecordCue: { stack: into } }, step));

  return {
    stack, stacks: show.stacks, cues, active, picked, naming, setNaming, preview, previewed: () => previewed() !== undefined, endPreview: () => setPreviewed(undefined),
    holds: () => desk.live().holds,
    runs: () => show.runsOf(id() ?? 0) !== undefined,
    /** The cue stack that the table shows. With none, Record makes a new one. */
    open: (to: number | undefined) => batch(() => { show.choose(to === undefined ? undefined : { stack: to }); setSelection(NOTHING); setPreviewed(undefined); }),
    pick: (cue: number, how: How) => batch(() => { setSelection((was) => pressed(was, cue, how, ids())); setPreviewed(cue); }),
    /** The values of the programmer become the next cue of the open cue stack, or the first cue of a new one. The light on the stage stays when the last cue of the cue stack shows. */
    record: async () => {
      const [step, into] = [engine.newStep(), stack()];
      const isLast = into !== undefined && active() !== undefined && active() === ids().at(-1);
      const made = await (into ? recordInto(into.id, step) : added(() => engine.command("Record", step)));
      const of = made === undefined ? undefined : untrack(records).get(made)?.stack;
      if (made === undefined || of === undefined) return;
      if (!into) {
        // A chase goes on by itself, so 2 recorded cues would run away.
        say(await engine.command({ SetTiming: { stack: of, timing: "Cue" } }, step));
        show.choose({ stack: of });
      } else if (isLast) say(await engine.command({ Go: { stack: of } }));
      open(made);
    },
    /** The selected cue gets the values of the programmer in place of its own. It keeps its id, its name and its times. */
    replace: async ({ id: cue }: Cue) => {
      const [step, into] = [engine.newStep(), stack()];
      const made = into && (await recordInto(into.id, step));
      const light = made === undefined ? undefined : untrack(records).get(made)?.light;
      if (made !== undefined && light) await change([{ Set: { of: refOf(cue), to: { refers: null, light } } }, { Remove: refOf(made) }], step);
    },
    /** Each value of the programmer goes into the cue that has given it until now, and a value that no cue gives goes into the cue that shows. */
    update: async () => {
      const reply = await engine.updateSources();
      if (typeof reply !== "object" || !("UpdateSources" in reply)) return void say(reply);
      const { sources, active: shown } = reply.UpdateSources;
      const into = shown.find((each) => each.stack === id()) ?? shown.at(-1);
      if (!into) return desk.say("Start a cue stack first: Update stores the values in the cue that shows");
      if (say(await engine.program({ Confirm: { lines: [{ sources, palette: false }], cue: into } }))) say(await engine.command({ Release: { target: null, fade: 0 } }));
    },
    /** A cue with the light and the times of this one, after it. */
    copy: async (cue: Cue) => { const [made] = (await change([{ Do: { Copy: refOf(cue.id) } }])) ?? []; if (made) open(made.id); },
    /** A new cue stack with 1 cue that has no light yet. */
    addStack: async () => {
      const step = engine.newStep();
      const made = await change([{ Put: { new: 1, is: { Stack: {} } } }, { Put: { new: 2, is: { Cue: { stack: { New: 1 } } } } }], step);
      const [of, cue] = [made?.find(({ kind }) => kind === "Stack"), made?.find(({ kind }) => kind === "Cue")];
      if (!of || !cue) return;
      say(await engine.command({ SetTiming: { stack: of.id, timing: "Cue" } }, step));
      show.choose({ stack: of.id });
      open(cue.id);
    },
    remove: (of: readonly Cue[]) => change(of.map((cue) => ({ Remove: refOf(cue.id) }))),
    /** Puts the cue before another one, or with null at the end. */
    order: (cue: number, before: number | null) => change([{ Order: { of: refOf(cue), before: before === null ? null : refOf(before) } }]),
    /** The cue before which this one goes when it moves by 1 place. Undefined: it is there already. */
    beside: ({ number }: Cue, by: 1 | -1): number | null | undefined => (by < 0 ? ids()[number - 2] : number < ids().length ? (ids()[number + 1] ?? null) : undefined),
    rename: (cue: Cue, name: string) => set([cue], { name }),
    renameStack: show.rename,
    setFadeIn: (of: readonly Cue[], seconds: number) => set(of, { fade_in: seconds }),
    setHold: (of: readonly Cue[], seconds: number) => set(of, { hold: seconds }),
    /** Whether each cue of the cue stack waits for Go, or the next cue comes after the wait time. */
    setWaits: (waits: boolean) => { const now = stack(); if (now) void show.set(now, { timing: waits ? "Cue" : "Chase" }); },
    go: () => { const now = stack(); setPreviewed(undefined); if (now) void show.go(now); },
    back: () => { const now = stack(); setPreviewed(undefined); if (now) void show.back(now); },
    stop: () => { const now = stack(); if (now) void show.stop(now.id); },
  };
}

/** Fixtures with the same values in the programmer, or 1 group with no fixture. */
export interface HeldRow {
  /** Its fixtures or its group. It stays while their values change together. */
  key: string;
  /** The values, to see a change. */
  values: string;
  refs: readonly Ref<"Fixture" | "Group">[];
  colour: string | undefined;
}
const WIDE = 65535;
const cssOf = ({ red, green, blue }: Rgb) => `rgb(${[red, green, blue].map((part) => (part * 100) / WIDE).join("% ")}%)`;

/** What the programmer has values for. The last change is at the top. */
export function createProgrammerRows(engine: Engine, desk: Fabric) {
  const found = createMemo(() => {
    const now = engine.picture();
    const lights = now?.lights ?? [];
    const channels = now?.held_channels ?? [];
    const rows = new Map<string, Omit<HeldRow, "key">>();
    const put = (what: unknown, held: readonly HeldLight[], ref: Ref<"Fixture" | "Group">) => {
      const values = `${ref.kind} ${JSON.stringify(what)}`;
      const colour = held.find((light) => light.colour)?.colour;
      rows.set(values, { values, refs: [...(rows.get(values)?.refs ?? []), ref], colour: colour ? cssOf(colour) : undefined });
    };
    for (const { group, held } of now?.programmer.groups ?? []) {
      const ref = desk.all("Group").find(({ name }) => name === group);
      if (ref) put([ref.id, held], [held], { kind: "Group", id: ref.id });
    }
    for (const { fixture, first, lights: count, universe, address, channels: size } of now?.patch ?? []) {
      const held = lights.filter(({ light }) => light >= first && light < first + count);
      const raw = channels.filter((run) => run.universe === universe && run.address < address + size && run.address + run.count > address).map((run) => [run.address - address, run.count]);
      if (held.length > 0 || raw.length > 0) put([held.map(({ light, ...values }) => [light - first, values]), raw], held, { kind: "Fixture", id: fixture });
    }
    return [...rows.values()].map((row): HeldRow => ({ ...row, key: JSON.stringify(row.refs) }));
  }, [], { equals: (was, now) => JSON.stringify(was) === JSON.stringify(now) });
  const rows = createMemo<readonly HeldRow[]>((was) => {
    const placeOf = ({ key, values }: HeldRow) => was.findIndex((row) => row.key === key && row.values === values);
    return [...found()].sort((a, b) => placeOf(a) - placeOf(b));
  }, []);
  return {
    rows,
    release: async ({ refs }: HeldRow) => {
      const [first] = refs;
      const picture = untrack(engine.picture);
      if (!first || !picture) return;
      const target = first.kind === "Group" ? takerOf(first, { picture, nameOf: (group) => desk.get(group)?.name ?? "" }) : { Members: { members: refs.map(({ id }) => memberOf(id)) } };
      desk.say(commandError(await engine.command({ Release: { target, fade: 0 } })));
    },
  };
}

export type PaletteKind = "Colour" | "Position";
export interface Palette {
  name: string;
  /** Position palettes have none. */
  colour?: string | undefined;
}

/** The palettes of the show. The engine has a palette by its name. */
export function createPalettes(engine: Engine, desk: Fabric) {
  const { picture } = engine;
  const controls = desk.values.controls();
  const list = { Colour: createMemo<readonly Palette[]>(() => (picture()?.palettes ?? []).map(({ name, light, colour }) => ({ name, colour: cssOf(light ?? colour) }))), Position: createMemo<readonly Palette[]>(() => (picture()?.position_palettes ?? []).map(({ name }) => ({ name }))) };
  const controlOf = (kind: PaletteKind) => controls().find(({ of }) => of === kind);
  const [naming, setNaming] = createSignal<{ kind: PaletteKind; name: string }>();
  const send = async (command: Command) => { const why = commandError(await engine.command(command), "cues"); desk.say(why); return why === undefined; };
  /** Why the selected fixtures cannot take or give a palette of this kind. */
  const off = (kind: PaletteKind) => (desk.targets().length === 0 ? "Select a fixture or a group first" : controlOf(kind) ? undefined : `The selected fixtures have no ${kind.toLowerCase()}`);
  const colourNow = (): PercentColour | undefined => { const control = controlOf("Colour"); const now = control && desk.values.shown(control).now; return now && "Colour" in now ? now.Colour : undefined; };
  const wide = (percent: number) => Math.round((percent * WIDE) / 100);
  return {
    of: (kind: PaletteKind) => list[kind](),
    off, naming, setNaming,
    /** The selected fixtures and groups take the palette. */
    apply: async (kind: PaletteKind, palette: string) => {
      const now = untrack(picture);
      if (!now) return;
      const replies = await Promise.all(desk.targets().map((ref) => {
        const to = { target: takerOf(ref, { picture: now, nameOf: (group) => desk.get(group)?.name ?? "" }), palette, fade: 0 };
        return engine.command(kind === "Colour" ? { ApplyPalette: to } : { ApplyPositionPalette: to });
      }));
      const whys = replies.map((reply) => commandError(reply));
      if (!whys.includes(undefined)) desk.say(whys[0]);
    },
    /** The colour or the positions of the selected fixtures become a new palette, or the values of `over`. */
    store: async (kind: PaletteKind, over?: string) => {
      const name = over ?? freeName(list[kind](), kind);
      const colour = colourNow();
      if (kind === "Colour" && !colour) return desk.say("Set a colour first");
      const [group] = desk.selected("Group");
      const command: Command = kind === "Colour"
        ? { SetColourPalette: { name, red: wide(colour!.red), green: wide(colour!.green), blue: wide(colour!.blue) } }
        : { SetPositionPalette: { name, members: desk.selected("Fixture").map(({ id }) => memberOf(id)), ...(group && desk.fixturesOf(group.id).length === 0 ? { group: desk.get(group)?.name ?? "" } : {}) } };
      if ((await send(command)) && over === undefined) setNaming({ kind, name });
    },
    rename: async (kind: PaletteKind, from: string, to: string) => { if (await send({ RenamePalette: { kind, from, to } })) setNaming(undefined); },
    remove: (kind: PaletteKind, name: string) => send({ RemovePalette: { kind, name } }),
  };
}
