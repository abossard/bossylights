// The messages for the widgets Cue stack, Programmer values and Palettes. The cues come as things with their ids, and each edit of a cue goes by its id. No widget of them knows a message.
import { batch, createComputed, createEffect, createMemo, createSignal, on, untrack } from "solid-js";
import { createStore, reconcile } from "solid-js/store";
import type { Engine, ShowEdits, ShowThings } from "../engine";
import type { Command, CueShows, HeldLight, Position, Reply } from "../engine-api";
import { commandError } from "../refusals";
import { holdLetters } from "./ahead";
import { NOTHING, pressed, type How, type Selection } from "./selection";
import type { Fabric } from "./store";
import { freeName, type Of, type PercentColour, type Ref, type What } from "./things";
import { memberOf, until } from "./today";
import type { GridCell } from "../engine-api";
import { createGive } from "./today-give";
import { createCueLines } from "./cue-lines";
import { createShow, cssOf, type Stack } from "./today-show";
import { createStage } from "./today-stage";
import { takerOf } from "./today-values";
import { createSameItems } from "./same-items";

type CueRecord = Extract<ShowThings["things"][number]["is"], { Cue: unknown }>["Cue"];
/** A cue of the open cue stack. `number` is its place, from 1. `hold`: the wait time before the next cue. */
export interface Cue {
  id: number;
  number: number;
  name: string;
  fadeIn: number;
  hold: number;
  /** It waits for Go. Else the next cue comes after the wait time. */
  waits: boolean;
  /** The cue stacks that the cue contains. */
  contains: NonNullable<CueRecord["contains"]>;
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
    .map(({ id: each, record: { name, fade_in, hold, next, contains = [] } }, at): Cue => ({ id: each, number: at + 1, name, fadeIn: fade_in, hold, waits: next === "Go", contains })), { key: "id" })));
  const cues = () => stored.cues;
  const ids = () => cues().map((cue) => cue.id);
  /** The cue that shows now, when the engine says it: a cue stack with chase timing has none. */
  const active = createMemo(() => { const number = show.runsOf(id() ?? 0)?.cue; return cues().find((cue) => cue.number === number)?.id; });
  /** How many seconds or beats the active cue still stays. */
  const nextIn = () => show.runsOf(id() ?? 0)?.nextIn;

  const [selection, setSelection] = createSignal<Selection>(NOTHING);
  const picked = createMemo(() => cues().filter((cue) => selection().ids.includes(cue.id)));
  /** The cue whose name is open, or the open cue stack. */
  const [naming, setNaming] = createSignal<number | "stack">();
  /** The cue whose light the Rig shows in place of the output. */
  const [previewed, setPreviewed] = createSignal<number>();
  const preview = createMemo(() => { const cue = cues().find((each) => each.id === previewed()); return cue && cue.id !== active() ? cue : undefined; });
  const held = createMemo(() => (previewed() === undefined ? "" : JSON.stringify([desk.targets(), engine.picture()?.lights, engine.picture()?.programmer.groups])));
  // Another button, or a press on one: he works with it and not with a cue, and the Rig shows the light of the stage.
  createComputed(on(show.chosen, () => batch(() => { setSelection(NOTHING); setPreviewed(undefined); }), { defer: true }));
  // He works with the light of the stage again, so the Rig shows it.
  createEffect(on(held, (_, before) => { if (before) setPreviewed(undefined); }));

  const say = (reply: Awaited<ReturnType<Engine["command"]>>) => { const why = commandError(reply); desk.say(why); return why === undefined; };
  const change = async (edits: ShowEdits, step?: number) => {
    const reply = await engine.change(edits, step);
    return say(reply) ? (typeof reply === "object" && "Made" in reply ? reply.Made.made : []) : undefined;
  };
  const set = (of: readonly Cue[], to: Record<string, unknown>) => change(of.map((cue) => ({ Set: { of: refOf(cue.id), to } })));
  /** The name of a new cue opens only in the widget Cue stack, so only then are the letters for it. */
  const holdName = () => (desk.isOpen("cues") ? holdLetters() : () => {});
  /** The new cue is selected, and its name is open. */
  const open = (cue: number) => batch(() => { setSelection({ ids: [cue], from: cue }); setPreviewed(undefined); setNaming(desk.isOpen("cues") ? cue : undefined); });
  /** Does what makes 1 cue, and waits for the cue. */
  const added = async (does: () => ReturnType<Engine["command"]>) => {
    const before = new Set(untrack(order));
    if (!say(await does())) return undefined;
    const made = () => order().find((each) => !before.has(each));
    await until(() => !engine.ready() || made() !== undefined);
    return untrack(made);
  };

  /** The cue whose values he took into the programmer: Update stores them there. */
  const [edited, setEdited] = createSignal<{ stack: number; cue: number }>();
  const editing = createMemo(() => {
    const now = edited();
    const place = now ? order().filter((each) => records().get(each)?.stack === now.stack).indexOf(now.cue) : -1;
    return now && place >= 0 ? { stack: now.stack, cue: place + 1 } : undefined;
  });
  // The cue that he edited last, until the programmer holds other values. Undo and Redo bring its values back, and then he edits it again.
  const [left, setLeft] = createSignal<{ cue: NonNullable<ReturnType<typeof edited>>; by: "Undo" | "Empty" }>();
  const leave = (by: "Undo" | "Empty") => batch(() => { const cue = untrack(edited); if (cue) setLeft({ cue, by }); setEdited(undefined); });
  const isEdit = (step: { act: string; of: string } | null | undefined) => step?.act === "Edit" && step.of === "Cue";
  // Undo of Edit cue takes the values of the cue out of the programmer, so Update must not replace the cue with the rest.
  const undidEdit = createMemo(() => isEdit(engine.picture()?.steps.redo));
  createComputed(() => { if (undidEdit()) leave("Undo"); });
  // The values went into a cue or were released, so nothing waits for a cell or for Update.
  // A memo: an empty cue that he edits holds nothing until he sets a value, and he still edits it.
  const holds = createMemo(() => desk.live().holds);
  createComputed(() => { if (!holds()) { desk.setRecording(undefined); leave("Empty"); } });
  createComputed(() => {
    const [was, steps] = [left(), engine.picture()?.steps];
    if (!was || !desk.live().holds || undidEdit()) return;
    // A new value empties Redo, so with a step in Redo the values came back with Undo.
    if (was.by === "Empty" ? steps?.redo : isEdit(steps?.undo)) setEdited(was.cue);
    setLeft(undefined);
  });
  const { rows: programmerFx } = desk.part(createGive);
  /** The name that the engine gives a new cue from its contents, while Record waits for a cell, and the one that the operator typed in its place. */
  const [proposed, setProposed] = createSignal("");
  const [typedName, setNewName] = createSignal<string>();
  const newName = () => typedName() ?? proposed();
  createEffect(on(() => desk.recording(), async (way) => {
    batch(() => { setProposed(""); setNewName(undefined); });
    if (way !== "add") return;
    const reply = await engine.recordName();
    if (typeof reply === "object" && "RecordName" in reply) setProposed(reply.RecordName.name);
  }));
  // Record waits in the window and on the controller at the same time: `recorded` counts each change that a control or a button of a page made.
  const [seen, setSeen] = createSignal<number>();
  createEffect(on(() => engine.picture()?.controller.recorded, (count, before) => {
    if (count !== undefined && before !== undefined && count > before) desk.setRecording(untrack(engine.picture)?.controller.records ? "add" : undefined);
    setSeen(count);
  }));
  createEffect(() => {
    const [count, waits, name] = [seen(), desk.recording() === "add", typedName()?.trim() ?? ""];
    if (engine.ready() && count !== undefined) void engine.showRecording({ waits, name: waits ? name : "", seen: count });
  });
  /** The values of the programmer become the next cue of `into`, or the first cue of a new cue stack, on the cell `at`. With no name that he typed, the engine gives the name of the contents. The light on the stage stays: the cue stack goes to the new cue at once. */
  const recordInto = async (into: Stack | undefined, at?: GridCell, name = "") => {
    const drop = holdName();
    const page = untrack(show.page);
    // A new cue stack gets its button on the open page: on the cell that he selected, else on the first free one.
    const target = at ?? untrack(() => show.free() ?? show.firstFree());
    if (!into && page && !target) { drop(); return desk.say("Page: full"); }
    const empty = into && toFill(into);
    if (into && empty !== undefined) {
      const cue = untrack(order).filter((each) => untrack(records).get(each)?.stack === into.id)[empty - 1]!;
      if (!say(await engine.command({ RecordAndGo: { stack: into.id, cue: empty, name } }))) return drop();
      open(cue);
      return desk.say(`Recorded: ${into.name}, cue ${empty}` + await nothingSays(cue));
    }
    // 1 command makes the cue with its name and its place, so an answer that is lost on its way loses none of them.
    const made = await added(() => engine.command(into ? { RecordAndGo: { stack: into.id, cue: null, name } } : { RecordAt: { at: page && target ? [untrack(show.number), target] : null, name } }));
    const of = made === undefined ? undefined : untrack(records).get(made)?.stack;
    if (made === undefined || of === undefined) return drop();
    if (!into) { await until(() => !engine.ready() || show.stackOf(of) !== undefined); show.showStack(of); }
    const stackName = untrack(() => show.stackOf(of))?.name ?? "";
    open(made);
    const number = untrack(order).filter((each) => untrack(records).get(each)?.stack === of).indexOf(made) + 1;
    desk.say((into ? `Recorded: ${into.name}, cue ${number}` : `Recorded: ${stackName}${page && target ? ` · ${page.name}, column ${target[0]}, row ${target[1]}` : ""}`) + await nothingSays(made));
  };
  /** The empty cue of `of` that Record fills in place of a new one, counted from 1: the selected one, else its only cue. */
  const toFill = (of: Stack) => {
    const own = order().filter((each) => records().get(each)?.stack === of.id);
    const [one, ...more] = of.id === id() ? picked() : [];
    const at = one && more.length === 0 ? own.indexOf(one.id) : own.length === 1 ? 0 : -1;
    const cue = records().get(own[at] ?? 0);
    const isEmpty = cue && (cue.values?.rows.length ?? 0) + (cue.values?.fx?.length ?? 0) + (cue.contains?.length ?? 0) === 0;
    return isEmpty ? at + 1 : undefined;
  };
  /** What Record adds when the new values change nothing (tracking): the cue shows the same as the one before it. */
  const nothingSays = async (cue: number) => {
    const answer = await desk.once({ cue });
    return answer && "CueContents" in answer && !answer.CueContents.changes ? " · changes nothing" : "";
  };
  /** What a change of a cue does to the cue after it, while a cue with a next one waits for such a press. */
  const nextSays = () => {
    const changed = desk.live().holds ? goals() : picked().map(({ number }) => ({ stack: stack()?.id ?? 0, cue: number }));
    const [first, ...more] = changed.filter(({ stack: of, cue }) => cue < (show.stackOf(of)?.cues ?? 0));
    if (!first) return undefined;
    const isOnly = engine.picture()?.cue_only === true;
    if (more.length > 0) return isOnly ? "Next cues stay as they are" : "Next cues follow";
    return isOnly ? `Cue ${first.cue + 1} stays as it is` : `Cue ${first.cue + 1} follows`;
  };
  const replaceIn = async (into: number, cue: number) => say(await engine.command({ RecordAndGo: { stack: into, cue } }));
  /** The values of the programmer, each with the cue that gives it until now, and the cue that takes a value that no cue gives. */
  const sourcesNow = async () => {
    const reply = await engine.updateSources();
    if (typeof reply !== "object" || !("UpdateSources" in reply)) return void say(reply);
    const { sources, active: shown } = reply.UpdateSources;
    return { sources, into: shown.find((each) => each.stack === id()) ?? shown.at(-1) };
  };
  /** Which values the programmer has, and which cues play. While he only changes a value, it stays the same. */
  const goalKey = createMemo(() => {
    const now = engine.picture();
    if (!now || !desk.live().holds) return "";
    const kinds = (held: HeldLight) => Object.entries(held).map(([key, value]) => (key === "light" ? value : key === "controls" ? Object.keys(value as object) : value !== null));
    return JSON.stringify([now.lights.map(kinds), now.programmer.groups.map(({ group, held }) => [group, kinds(held)]), now.held_channels, programmerFx(), now.cue_only, now.state.plays.map(({ stack: of, cue }) => [of, cue])]);
  });
  /** The groups and the fixtures that the cue `id` has values or FX for. */
  const placesOf = (cue: number): readonly Ref<"Fixture" | "Group">[] => {
    const record = records().get(cue);
    if (!record) return [];
    const own = [...(record.values?.rows ?? []), ...(record.values?.fx ?? [])];
    return own.flatMap(({ on: places }) => places.flatMap((place) => (place.kind === "Fixture" || place.kind === "Group" ? [{ kind: place.kind, id: place.id }] : [])));
  };
  const [found, setGoals] = createSignal<readonly { stack: number; cue: number }[]>([]);
  const goals = createMemo(() => { const cue = editing(); return cue ? [cue] : found(); });
  createEffect(on(goalKey, async (key) => {
    const now = key === "" ? undefined : await sourcesNow();
    if (key !== untrack(goalKey)) return;
    const all = (now?.sources ?? []).flatMap(({ cue }) => cue ?? now?.into ?? []);
    setGoals([...new Map(all.map(({ stack: of, cue }) => [`${of} ${cue}`, { stack: of, cue }])).values()]);
  }));
  /** The cue that Replace gives new values: the one that plays, else the last one. */
  const replaced = ({ id: of, cues: count }: Stack) => show.runsOf(of)?.cue ?? count;

  /** Where Update stores the values: the cue stack and the cue, or how many cues. */
  /** The cue that Edit cue takes: the selected one, else the one that shows, else the first one. */
  const toEdit = () => picked()[0] ?? cues().find((each) => each.id === active()) ?? cues()[0];
  const updateGoal = () => { const [first, ...more] = goals(); return more.length > 0 ? `${more.length + 1} cues` : first && `Cue ${first.cue}, ${show.stackOf(first.stack)?.name ?? ""}`; };

  /** The cue `number` of the cue stack `of`, as the show stores it. */
  const recordOf = (of: number, number: number) => records().get(order().filter((each) => records().get(each)?.stack === of)[number - 1] ?? 0);

  /** The FX that a cue plays, also those from the cues before it. */
  const fxOf = (shows: CueShows | undefined) => (shows?.fx ?? []).flatMap(([from, key]) => records().get(from)?.values?.fx?.filter((row) => row.key === key) ?? []);

  /** Each cue stack that a cue of the show contains, and the cue stack of that cue. */
  const contained = () => [...records().values()].flatMap(({ stack: of, contains = [] }) => contains.map((each) => ({ stack: of, inner: each.stack })));
  return {
    nextSays, editing,
    /** The switch of the operator: a change of a cue is in this cue only, and the next cue looks the same. Else it tracks. */
    isCueOnly: () => engine.picture()?.cue_only === true,
    setCueOnly: async (on: boolean) => { say(await engine.command({ SetCueOnly: { on } })); },
    contained, recordOf, fxOf, stack, stacks: show.stacks, cues, active, nextIn, picked, naming, setNaming, preview, previewed: () => previewed() !== undefined, endPreview: () => setPreviewed(undefined),
    holds: () => desk.live().holds,
    target: show.target, runs: () => show.runsOf(show.target()?.id ?? 0) !== undefined,
    /** The cue stack that the table shows. With none, Record makes a new one. */
    open: (to: number | undefined) => batch(() => { show.choose(to === undefined ? undefined : { stack: to }); setSelection(NOTHING); setPreviewed(undefined); }),
    pick: (cue: number, how: How) => batch(() => { setSelection((was) => pressed(was, cue, how, ids())); setPreviewed(cue); }),
    /** Records into the open cue stack, or into a new one on the next free cell. */
    record: () => recordInto(stack()),
    /** What Record does on this cue stack while it waits for a cell. */
    recordSays: (of: Stack) => {
      if (desk.recording() === "replace") return `Replace cue ${replaced(of)}`;
      const empty = toFill(of);
      return empty === undefined ? `Add cue ${of.cues + 1}` : `Record Cue ${empty}`;
    },
    /** What the button of the widget Cue stack says. */
    recordNext: () => {
      const of = stack();
      const empty = of && toFill(of);
      return empty === undefined ? `Record as cue ${cues().length + 1}` : `Record Cue ${empty}`;
    },
    newName, setNewName,
    /** Records on a cell of the page: into its cue stack, or into a new one on a free cell. */
    recordOn: (at: GridCell, of?: Stack) => {
      const [way, typed] = [desk.recording(), untrack(typedName)?.trim()];
      desk.setRecording(undefined);
      if (of) show.showStack(of.id);
      if (!of || way !== "replace") return recordInto(of, at, typed);
      const cue = replaced(of);
      return replaceIn(of.id, cue).then((done) => { if (done) desk.say(`Replaced: ${of.name}, cue ${cue}`); });
    },
    /** The selected cue gets the values of the programmer in place of its own, and the cue stack goes to it at once. It keeps its id, its name and its times. */
    replace: async ({ number }: Cue) => { const into = stack(); if (into && await replaceIn(into.id, number)) desk.say(`Replaced: ${into.name}, cue ${number}`); },
    /** The values and the FX of the selected cue go into the programmer, and its groups and fixtures are selected. With no selected cue it is the one that shows, else the first one. */
    edit: async () => {
      const of = stack();
      const cue = toEdit();
      if (!of || !cue) return;
      const refs = placesOf(cue.id);
      // An empty cue can be edited: Update puts the new values into it.
      if (refs.length === 0 && cue.contains.length > 0) return desk.say(`Cue ${cue.number}: only cue stacks`);
      if (!say(await engine.command({ EditCue: { stack: of.id, cue: cue.number } }, engine.newStep()))) return;
      const kind = refs.some((ref) => ref.kind === "Group") ? "Group" : "Fixture";
      batch(() => {
        setLeft(undefined);
        setEdited({ stack: of.id, cue: cue.id });
        if (refs.length > 0) desk.select(kind, [...new Set(refs.flatMap((ref) => (ref.kind === kind ? [ref.id] : [])))]);
      });
      desk.goTo("channels");
    },
    updateGoal,
    toEdit,
    /** After Edit cue, the values of the programmer go into this cue, and no cue stack starts or moves. Else each value goes into the cue from which it comes, with Cue only into the cue that shows it, and a value that no cue gives goes into the cue that shows. */
    update: async () => {
      const [cue, goal] = [editing(), untrack(updateGoal)];
      const tell = () => desk.say(`Updated: ${goal}`);
      if (cue) { if (say(await engine.command({ UpdateEditedCue: cue }))) tell(); return; }
      const step = engine.gesture();
      const now = await sourcesNow();
      if (!now) return;
      const { sources, into } = now;
      if (!into) return desk.say("Start a cue stack");
      if (say(await engine.program({ Confirm: { lines: [{ sources, palette: false }], cue: into } }, step))) {
        // No cue has the values of a group with no fixture, so they stay in the Programmer.
        const picture = untrack(engine.picture);
        const target = picture?.programmer.groups.length ? { Members: { members: desk.part(createProgrammerRows).rows().flatMap(({ refs }) => refs.flatMap(({ kind, id: of }) => (kind === "Fixture" ? [memberOf(of)] : []))) } } : null;
        if (say(await engine.command({ Release: { target, fade: 0 } }, step))) tell();
      }
    },
    /** An empty cue with the times of this one, after it. It looks like this one (tracking). */
    addAfter: async ({ number, fadeIn, hold, waits }: Cue) => {
      const [of, before] = [stack()?.id, ids()[number]];
      if (of === undefined) return;
      const drop = holdName();
      const put = { Put: { new: 1, is: { Cue: { stack: of, auto_name: true, fade_in: fadeIn, hold, next: waits ? ("Go" as const) : ("Hold" as const) } } } };
      const [made] = (await change([put, ...(before === undefined ? [] : [{ Order: { of: { kind: "Cue" as const, id: { New: 1 } }, before: refOf(before) } }])])) ?? [];
      if (made) open(made.id);
      else drop();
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
    setWaits: (of: readonly Cue[], waits: boolean) => set(of, { next: waits ? "Go" : "Hold" }),
    /** Starts this cue with its Fade in. A cue stack that is off starts with it. */
    goTo: async ({ number }: Cue) => { const now = stack(); setPreviewed(undefined); if (now) say(await engine.command({ GoToCue: { stack: now.id, cue: number } })); },
    go: () => { const now = show.target(); setPreviewed(undefined); if (now) void show.go(now); },
    back: () => { const now = show.target(); setPreviewed(undefined); if (now) void show.back(now); },
    stop: () => { const now = show.target(); if (now) void show.stop(now.id); },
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
  /** The names of its FX. */
  fx: readonly string[];
}
const WIDE = 65535;

/** What the programmer has values for. The last change is at the top. */
export function createProgrammerRows(engine: Engine, desk: Fabric) {
  const { given } = desk.part(createGive);
  /** The names of the FX that a fixture or a group with no fixture has. */
  const fxOf = ({ kind, id }: Ref<"Fixture" | "Group">) => given().flatMap(({ on: places, names }) =>
    places.some((place) => place.id === id && place.kind === kind || kind === "Fixture" && place.kind === "Group" && desk.fixturesOf(place.id).includes(id)) ? names : []);
  const found = createMemo(() => {
    const now = engine.picture();
    const lights = now?.lights ?? [];
    const channels = now?.held_channels ?? [];
    const rows = new Map<string, Omit<HeldRow, "key">>();
    const put = (what: unknown, held: readonly HeldLight[], ref: Ref<"Fixture" | "Group">) => {
      const fx = fxOf(ref);
      if (what === undefined && fx.length === 0) return;
      const values = `${ref.kind} ${JSON.stringify([what, fx])}`;
      const colour = held.find((light) => light.colour)?.colour;
      rows.set(values, { values, refs: [...(rows.get(values)?.refs ?? []), ref], colour: colour ? cssOf(colour) : undefined, fx });
    };
    const groups = now?.programmer.groups ?? [];
    for (const { id, name, fixtures } of desk.all("Group")) {
      const own = groups.find(({ group }) => group === name)?.held;
      if (own || fixtures.length === 0) put(own && [id, own], own ? [own] : [], { kind: "Group", id });
    }
    for (const { fixture, first, lights: count, universe, address, channels: size } of now?.patch ?? []) {
      const held = lights.filter(({ light }) => light >= first && light < first + count);
      const raw = channels.filter((run) => run.universe === universe && run.address < address + size && run.address + run.count > address).map((run) => [run.address - address, run.count]);
      put(held.length > 0 || raw.length > 0 ? [held.map(({ light, ...values }) => [light - first, values]), raw] : undefined, held, { kind: "Fixture", id: fixture });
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
      const step = engine.gesture();
      const [first] = refs;
      const picture = untrack(engine.picture);
      if (!first || !picture) return;
      const target = first.kind === "Group" ? takerOf(first, { picture, nameOf: (group) => desk.get(group)?.name ?? "" }) : { Members: { members: refs.map(({ id }) => memberOf(id)) } };
      desk.say(commandError(await engine.command({ Release: { target, fade: 0 } }, step)));
    },
  };
}

export type PaletteKind = "Colour" | "Position" | "Beam";
export interface Palette {
  /** The id of a Beam palette. The engine has the others by their name. */
  id?: number;
  name: string;
  /** A background of CSS: the colour, or for a Position palette a dot at its pan and tilt. */
  colour?: string | undefined;
  /** The gobo of a Beam palette, as the fixture library has it. */
  picture?: string | undefined;
  values?: readonly What[];
}
/** What a value sets. */
const setBy = (what: What): Of => ("Release" in what ? (what.Release as Of) : "Amount" in what ? what.Amount.of : "Choice" in what ? what.Choice.of : "Raw" in what ? { Raw: what.Raw.channel } : "Colour" in what ? "Colour" : "Position");
const pictureOf = (values: readonly What[]) => values.flatMap((what) => { const is = "Choice" in what && typeof what.Choice.is === "object" ? what.Choice.is : undefined; return is && "Gobo" in is ? [is.Gobo.picture] : is && "Shake" in is ? [is.Shake.picture] : []; }).find(Boolean) ?? undefined;
const isSame = (one: unknown, other: unknown) => JSON.stringify(one) === JSON.stringify(other);
/** The picture of a Position palette: pan from left to right, tilt from the bottom to the top. */
const dotOf = ({ pan, tilt }: Position) => `radial-gradient(circle at ${(pan * 100) / 65535}% ${100 - (tilt * 100) / 65535}%, var(--paper) 0 0.1875rem, transparent 0.25rem), var(--room)`;

/** The palettes of the show. */
export function createPalettes(engine: Engine, desk: Fabric) {
  const { picture } = engine;
  const controls = desk.values.controls();
  const [beams, setBeams] = createSignal<ReadonlyMap<number, Palette>>(new Map());
  engine.onThings(({ all, things, removed }) => setBeams((before) => {
    const next = new Map(all ? [] : before);
    for (const { kind, id } of removed) if (kind === "Palette") next.delete(id);
    for (const { id, is } of things) if ("Palette" in is) { const values = is.Palette.values as readonly What[]; next.set(id, { id, name: is.Palette.name, picture: pictureOf(values), values }); }
    return next;
  }));
  const list: Record<PaletteKind, () => readonly Palette[]> = {
    Colour: createSameItems<Palette>(() => (picture()?.palettes ?? []).map(({ name, light, colour }) => ({ name, colour: cssOf(light ?? colour) }))),
    Position: createSameItems<Palette>(() => (picture()?.position_palettes ?? []).map(({ name, at }) => ({ name, colour: dotOf(at) }))),
    Beam: createSameItems<Palette>(() => [...beams().values()].sort((one, other) => one.id! - other.id!)),
  };
  const controlOf = (kind: PaletteKind) => controls().find(({ of, group }) => (kind === "Beam" ? group === "Beam" : of === kind));
  const [naming, setNaming] = createSignal<{ kind: PaletteKind; name: string }>();
  /** What Store made, or the palette that has the same values. The next palette that he applies takes its mark. */
  const [stored, setStored] = createSignal<{ kind: PaletteKind; name: string }>();
  /** The palette with the same values, when the engine refuses a copy. It gets the mark. */
  const sameAs = (kind: PaletteKind, reply: Reply | undefined) => {
    const why = typeof reply === "object" && "Refused" in reply ? reply.Refused.reason : undefined;
    if (typeof why !== "object" || !("AlreadyStored" in why)) return;
    const { palette } = why.AlreadyStored;
    const same = list[kind]().find(({ id }, at) => (id ?? at + 1) === palette);
    if (same) setStored({ kind, name: same.name });
    return same;
  };
  const send = async (command: Command) => { const why = commandError(await engine.command(command)); desk.say(why); return why === undefined; };
  const change = async (edits: ShowEdits) => { const why = commandError(await engine.change(edits)); desk.say(why); return why === undefined; };
  /** Why the selected fixtures cannot take or give a palette of this kind. */
  const off = (kind: PaletteKind) => (desk.targets().length === 0 ? "Select a fixture or group" : controlOf(kind) ? undefined : `${kind}: not on the selection`);
  const colourNow = (): PercentColour | undefined => { const control = controlOf("Colour"); const now = control && desk.values.shown(control).now; return now && "Colour" in now ? now.Colour : undefined; };
  /** The Programmer has a colour for the selected fixtures. */
  const isColourSet = () => { const control = controlOf("Colour"); return control !== undefined && desk.values.shown(control).held; };
  const wide = (percent: number) => Math.round((percent * WIDE) / 100);
  /** The values of the beam in the Programmer for the selected fixtures, each with the name of its choice. */
  const beamNow = () => controls().flatMap((control) => {
    const { now, mixed, held } = desk.values.shown(control);
    if (control.group !== "Beam" || !held || mixed || !now) return [];
    const is = "Choice" in now && now.Choice.is !== "Open" ? now.Choice.is : undefined;
    return [{ now, name: is && control.ranges.find(({ what }) => "Choice" in what && isSame(what.Choice.is, is))?.name }];
  });
  /** The selected fixtures and groups take the Beam palette, and a cue then follows it. */
  const hold = async (id: number, step?: number) => {
    const now = untrack(picture);
    if (!now) return;
    const replies = await Promise.all(desk.targets().map((ref) => engine.command({ HoldPalette: { target: takerOf(ref, { picture: now, nameOf: (group) => desk.get(group)?.name ?? "" }), palette: id } }, step)));
    const whys = replies.map((reply) => commandError(reply));
    if (!whys.includes(undefined)) desk.say(whys[0]);
  };
  const storeBeam = async (over?: Palette) => {
    const now = beamNow();
    if (now.length === 0) return desk.say("Set a beam value: gobo or prism");
    const values = now.map((each) => each.now);
    if (over) { if (await change([{ Set: { of: { kind: "Palette", id: over.id! }, to: { values } } }])) await hold(over.id!); return; }
    const names = now.flatMap(({ name }) => name ?? []);
    const own = [...names.filter((each) => /gobo/i.test(each)), ...names.filter((each) => !/gobo/i.test(each))].slice(0, 2).join(" ");
    const name = own && !list.Beam().some((each) => each.name === own) ? own : freeName(list.Beam(), own || "Beam");
    const drop = own ? undefined : holdLetters();
    const reply = await engine.change([{ Put: { new: 1, is: { Palette: { name, values } } } }]);
    desk.say(commandError(reply));
    const same = sameAs("Beam", reply);
    if (same) await hold(same.id!);
    if (typeof reply !== "object" || !("Made" in reply)) return drop?.();
    setStored({ kind: "Beam", name });
    for (const { id } of reply.Made.made) await hold(id);
    if (!own) setNaming({ kind: "Beam", name });
  };
  return {
    of: (kind: PaletteKind) => list[kind](),
    off, naming, setNaming, colourNow, isColourSet, stored,
    /** What Store made, when it is this palette. */
    storedAs: (kind: PaletteKind, name: string) => { const now = stored(); return now?.kind === kind && now.name === name ? now : undefined; },
    /** The basic colours become palettes of the show. */
    addBasicColours: () => send("AddBasicColours"),
    /** The selected fixtures and groups take the palette. */
    apply: async (kind: PaletteKind, { id, name: palette, values }: Palette) => {
      setStored(undefined);
      const lines = desk.part(createCueLines);
      // A cue gets the link to the palette, so a change of the palette changes the cue.
      if (lines.edited()) {
        const list = kind === "Colour" ? untrack(picture)?.palettes : untrack(picture)?.position_palettes;
        const what: What = id !== undefined ? ({ Palette: id } as unknown as What) : ({ PatchPalette: { kind, number: (list ?? []).findIndex(({ name }) => name === palette) + 1 } } as unknown as What);
        return desk.say(await lines.give([{ on: desk.targets(), what }], engine.gesture()));
      }
      if (id !== undefined && values) {
        const fits = values.some((what) => controls().some(({ of, group }) => group === "Beam" && isSame(of, setBy(what))));
        return fits ? hold(id, engine.gesture()) : desk.say("Palette: does not fit the selection");
      }
      const step = engine.gesture();
      const now = untrack(picture);
      if (!now) return;
      const replies = await Promise.all(desk.targets().map((ref) => {
        const to = { target: takerOf(ref, { picture: now, nameOf: (group) => desk.get(group)?.name ?? "" }), palette, fade: 0 };
        return engine.command(kind === "Colour" ? { ApplyPalette: to } : { ApplyPositionPalette: to }, step);
      }));
      const whys = replies.map((reply) => commandError(reply));
      if (!whys.includes(undefined)) desk.say(whys[0]);
    },
    /** The colour, the positions or the beam of the selected fixtures become a new palette, or the values of `over`. */
    store: async (kind: PaletteKind, over?: Palette) => {
      if (kind === "Beam") return storeBeam(over);
      const name = over?.name ?? freeName(list[kind](), kind);
      const colour = colourNow();
      if (kind === "Colour" && !colour) return desk.say("Set a colour");
      const [group] = desk.selected("Group");
      // The point of the last press in the room. The engine keeps it only when these heads still look there.
      const [at, to = null] = desk.part(createStage).aimed()?.points ?? [];
      const command: Command = kind === "Colour"
        ? { SetColourPalette: { name, red: wide(colour!.red), green: wide(colour!.green), blue: wide(colour!.blue) } }
        : { SetPositionPalette: { name, members: desk.selected("Fixture").map(({ id }) => memberOf(id)), ...(group && desk.fixturesOf(group.id).length === 0 ? { group: desk.get(group)?.name ?? "" } : {}), ...(at ? { look: { at, to } } : {}) } };
      const drop = over === undefined ? holdLetters() : undefined;
      const reply = await engine.command(command);
      desk.say(commandError(reply));
      if (sameAs(kind, reply) === undefined && commandError(reply) === undefined && over === undefined) batch(() => { setStored({ kind, name }); setNaming({ kind, name }); });
      else drop?.();
    },
    rename: async (kind: PaletteKind, { id, name: from }: Palette, to: string) => {
      const why = commandError(kind === "Beam" ? await engine.change([{ Set: { of: { kind: "Palette", id: id! }, to: { name: to } } }]) : await engine.command({ RenamePalette: { kind, from, to } }));
      desk.say(why);
      if (why === undefined) batch(() => { setNaming(undefined); setStored((now) => (now?.kind === kind && now.name === from ? { kind, name: to } : now)); });
      return why;
    },
    remove: (kind: PaletteKind, { id, name }: Palette) => (kind === "Beam" ? change([{ Remove: { kind: "Palette", id: id! } }]) : send({ RemovePalette: { kind, name } })),
  };
}
