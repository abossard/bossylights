// The FX that the operator builds: its layers and what it drives, for the fixtures and groups that he selected. This file has the messages for it, and no widget knows one.
import { batch, createEffect, createMemo, createSignal, untrack } from "solid-js";
import type { Engine, ShowEdits, ShowThings } from "../engine";
import type { Command, CueColour } from "../engine-api";
import { fxFaultText } from "../picture";
import { commandError } from "../refusals";
import { cellsOf, changeLayer, keyOfPattern, moveLayer, nameOfPattern, newFx, newLayer, type Draws, type Fx, type Layer, type Light, type Pattern, type ScriptFile } from "./fx";
import { holdLetters } from "./ahead";
import { createKept } from "./kept";
import type { Fabric } from "./store";
import { ALL, type Ref } from "./things";
import { eachPart } from "./selection";
import { until, wireRefs, type Topic } from "./today";

export type { ScriptFile } from "./fx";
/** What a script draws to an example of music: red, green and blue of each cell of each picture. */
export interface Film { columns: number; rows: number; rate: number; pictures: Uint8Array }
/** The FX in the widgets. `of`: the FX of the show that it comes from. `typed`: the name that he typed, else it has the name of the FX of `of` or of what its first layer draws. */
interface Draft { of: number | undefined; fx: Fx; typed?: string | undefined }
/** An FX of the show. */
export interface Stored { id: number; name: string; fx: Fx }
type Is = ShowThings["things"][number]["is"];
type Row = NonNullable<Extract<Is, { Hand: unknown }>["Hand"]["fx"]>[number];
type Taker = Ref<"Fixture" | "Group">;

export const FX_KINDS = ["All", "With music", "Without music"] as const;
type FxKind = (typeof FX_KINDS)[number];
export const NO_SEARCH = { text: "", kind: "All" } as const;

const HAND = { kind: "Hand", id: 1 } as const;
/** As text with the keys in 1 order: the engine sends an FX back with its keys in another order. */
const textOf = (value: unknown) => JSON.stringify(value, (_, part: unknown) => (part && typeof part === "object" && !Array.isArray(part) ? Object.fromEntries(Object.entries(part).sort(([one], [other]) => one.localeCompare(other))) : part));
const isSame = (one: unknown, other: unknown) => textOf(one) === textOf(other);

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
  const [scripts, setScripts] = createSignal<readonly ScriptFile[]>([]);
  createEffect(() => { if (engine.ready()) void engine.fxScripts().then((reply) => typeof reply === "object" && "FxScripts" in reply && setScripts(reply.FxScripts.scripts)); });
  const nameOf = (pattern: Pattern) => nameOfPattern(pattern, scripts());

  const [draft, setDraft] = createSignal<Draft>({ of: undefined, fx: newFx({ Script: "audiofire.js" }) });
  const fx = () => draft().fx;
  const [picked, setPicked] = createSignal<number>();
  /** The selected layer, else the highest one. */
  const layer = createMemo(() => fx().layers.find(({ key }) => key === picked()) ?? fx().layers.at(-1)!);
  /** The next press in the library adds a layer. */
  const [isAdding, setAdding] = createSignal(false);
  /** The field with the name of the FX is open. */
  const [isNaming, setNaming] = createSignal(false);

  // The FX of the show, and those that the Programmer has.
  const [stored, setStored] = createSignal<ReadonlyMap<number, Omit<Stored, "id">>>(new Map());
  const [uses, setUses] = createSignal<ReadonlyMap<number, readonly number[]>>(new Map());
  const [held, setHeld] = createSignal<readonly Row[]>([]);
  // The changes of an FX that is not on the stage are only in the window, and Undo takes them back here. A change of the show ends these steps, so Undo keeps the order.
  const [past, setPast] = createSignal<readonly Draft[]>([]);
  const [future, setFuture] = createSignal<readonly Draft[]>([]);
  /** The gesture of the last step: 1 drag is 1 step. */
  let ofStep = 0;
  const forget = () => { setPast([]); setFuture([]); ofStep = 0; };
  engine.onThings(({ all, things, removed }) => batch(() => {
    if (!all && things.length + removed.length > 0) forget();
    const kept = <T,>(before: ReadonlyMap<number, T>, kind: string, of: (is: Is) => T | undefined) => {
      const next = new Map(all ? [] : before);
      for (const gone of removed) if (gone.kind === kind) next.delete(gone.id);
      for (const { id, is } of things) { const now = of(is); if (now !== undefined) next.set(id, now); }
      return next;
    };
    setStored((before) => kept(before, "Fx", (is) => ("Fx" in is ? { name: is.Fx.name, fx: is.Fx.fx as Fx } : undefined)));
    setUses((before) => kept(before, "Cue", (is) => ("Cue" in is ? (is.Cue.values?.fx ?? []).flatMap(({ fx: of }) => (typeof of === "object" && "Stored" in of ? [of.Stored] : [])) : undefined)));
    if (all || removed.some(({ kind }) => kind === "Hand")) setHeld([]);
    for (const { is } of things) if ("Hand" in is) setHeld(is.Hand.fx ?? []);
  }));
  const own = createMemo(() => { const { of } = draft(); return of === undefined ? undefined : stored().get(of); });
  /** The name while he types none. */
  const autoName = () => own()?.name ?? nameOf(fx().layers[0]!.draws);
  const shownName = () => draft().typed ?? autoName();
  /** The words for the FX of a row of a cue: the patterns of its layers, also of an FX of the Library. */
  const wordsOf = (of: unknown) => {
    const now = of as { Own: Fx } | { Stored: number } | "Off";
    const its = typeof now !== "object" ? undefined : "Own" in now ? now.Own : stored().get(now.Stored)?.fx;
    return its?.layers.map(({ draws }) => nameOf(draws)).join(", ") ?? "No FX";
  };

  // For whom it is: what he selected, else each fixture.
  const whom = createMemo<readonly Taker[]>(() => (desk.targets().length > 0 ? desk.targets() : [ALL]));
  const wire = (refs: readonly Taker[]) => (wireRefs(refs, engine.picture()?.groups ?? []) ? eachPart(refs) : undefined);
  const on = createMemo(() => wire(whom()), undefined, { equals: isSame });
  const row = createMemo(() => { const now = own(); return { on: on() ?? [], fx: now && isSame(now.fx, fx()) ? { Stored: draft().of! } : { Own: fx() } }; });
  /** The row of the Programmer for these fixtures and groups. */
  const live = createMemo(() => held().find((each) => each.fx !== "Off" && isSame(each.on, on())));
  /** The other FX that play live, on other fixtures: the button Stop does not stop these. */
  const elsewhere = createMemo(() => held().filter((each) => each.fx !== "Off" && !isSame(each.on, on())), undefined, { equals: isSame });
  /** Selects these in "For". An FX that is live stays on its fixtures. */
  const select = (refs: readonly Ref<"Fixture" | "Group">[]) => batch(() => {
    const ids = (kind: Taker["kind"]) => refs.filter((ref) => ref.kind === kind && !(ref.kind === ALL.kind && ref.id === ALL.id)).map(({ id }) => id);
    desk.select("Fixture", ids("Fixture"));
    if (ids("Group").length > 0) desk.select("Group", ids("Group"), true);
  });

  const say = (reply: Awaited<ReturnType<Engine["change"]>>) => { const why = commandError(reply); if (why !== undefined) desk.say(why); return why === undefined; };
  // Only the newest change waits while 1 is on its way, so a slow engine gets no queue from a drag.
  let next: { edits: ShowEdits; step: number } | undefined;
  let isSending = false;
  const toHand = async (edits: ShowEdits) => {
    next = { edits, step: engine.gesture() };
    if (isSending) return;
    isSending = true;
    try {
      for (let now = next; now; now = next!) { next = undefined; say(await engine.change(now.edits, now.step)); }
    } finally {
      isSending = false;
    }
  };
  const give = () => toHand([{ Do: { Give: { to: HAND, values: { rows: [], fx: [untrack(row)] } } } }]);
  /** Changes the FX. While it is on the stage, the stage gets the same change. */
  /** `keeps`: Undo takes it back here. On the stage, the engine has the step. */
  const put = (next: Draft, keeps = true) => {
    const isLive = untrack(live) !== undefined;
    if (keeps && !isLive) {
      const step = engine.gesture();
      if (step !== ofStep) setPast([...untrack(past), untrack(draft)]);
      ofStep = step;
      setFuture([]);
    }
    setDraft(next);
    if (isLive) void give();
  };
  // Undo of the engine can take back a change of the FX on the stage. Then the window shows the FX of the stage.
  createEffect((before: { on: string; fx: string | undefined } | undefined) => {
    const now = live()?.fx;
    const next = { on: JSON.stringify(on()), fx: now && JSON.stringify(now) };
    if (before && next.on === before.on && before.fx && next.fx && before.fx !== next.fx && !isSending && typeof now === "object") {
      const of = "Stored" in now ? now.Stored : untrack(draft).of;
      const fx = "Own" in now ? (now.Own as Fx) : untrack(stored).get(now.Stored)?.fx;
      if (fx) setDraft((was) => ({ ...was, of, fx: structuredClone(fx) }));
    }
    return next;
  });
  const change = (make: (fx: Fx) => Fx) => put({ ...untrack(draft), fx: make(untrack(fx)) });

  /** The group for which the FX is, with the places of its fixtures. */
  const group = createMemo(() => { const [ref, ...more] = whom(); return ref?.kind === "Group" && ref.id !== ALL.id && more.length === 0 ? engine.picture()?.groups.find(({ name }) => name === desk.get(ref)?.name) : undefined; });

  const [kept, keep] = createKept<readonly string[]>(() => `bossylights-fx-favourites ${location.search}`, ["audiofire.js", "audiodigitalrain.js", "audioplasma.js", "shaperainbow.js", "shapewave.js", "audioequalizer2d.js"]);
  const favourites = createMemo<ReadonlySet<string>>(() => new Set(kept()));

  /** What the FX library shows: the text in its search, and which FX he wants to see. */
  const [search, setSearch] = createSignal<{ text: string; kind: FxKind }>(NO_SEARCH);

  return {
    scripts, search, setSearch, wordsOf,
    /** Stores script files of the operator, and says for the last one whether it is in the library. */
    addScripts: async (files: readonly File[]) => {
      for (const { name: file, text } of await Promise.all(files.map(async (each) => ({ name: each.name, text: await each.text() })))) {
        if (!file.endsWith(".js")) return desk.say(`${file}: not a .js script`);
        const reply = await engine.addFxScript(file, text);
        if (typeof reply !== "object" || !("FxScripts" in reply)) return desk.say(`${file}: not added · Engine: no answer`);
        setScripts(reply.FxScripts.scripts);
        const failure = reply.FxScripts.failures.find(({ path }) => path === file);
        if (failure) return desk.say(`${file}: not added · ${fxFaultText(failure.why)}`);
        desk.say(`Added: ${nameOf({ Script: file })}`);
      }
    },
    film: createFilms(engine), nameOf, fx, name: shownName, layer, setLayer: (key: number) => batch(() => { setPicked(key); setAdding(false); }), isAdding, setAdding, isNaming, setNaming,
    history: {
      name: (way: "Undo" | "Redo") => ((way === "Undo" ? past() : future()).length > 0 ? `Change FX ${shownName()}` : undefined),
      step: (way: "Undo" | "Redo") => {
        const [from, setFrom, to, setTo] = way === "Undo" ? [past, setPast, future, setFuture] as const : [future, setFuture, past, setPast] as const;
        const next = from().at(-1);
        if (!next) return;
        batch(() => { setTo([...to(), draft()]); setFrom(from().slice(0, -1)); setDraft(next); });
        ofStep = 0;
      },
    },
    change, set: (part: Partial<Layer>, key = layer().key) => change((now) => changeLayer(now, key, part)),
    /** The selected layer draws this, or a new layer on top when he adds one. */
    pick: (pattern: Draws, isNew = isAdding(), at = fx().layers.length) => batch(() => {
      const { fx: now } = draft();
      // Another pattern is a new FX, so Store proposes the name of this pattern and not that of the stored FX.
      if (!isNew) return put({ ...draft(), ...(keyOfPattern(pattern) === keyOfPattern(layer().draws) ? {} : { of: undefined }), fx: changeLayer(now, layer().key, { draws: pattern, settings: {} }) });
      const layerNow = newLayer(pattern, now.layers);
      put({ ...draft(), fx: { ...now, layers: [...now.layers.slice(0, at), layerNow, ...now.layers.slice(at)] } });
      setPicked(layerNow.key);
      setAdding(false);
      return undefined;
    }),
    remove: (key = layer().key) => { if (fx().layers.length > 1) change((now) => ({ ...now, layers: now.layers.filter((each) => each.key !== key) })); },
    move: (key: number, to: number) => change((now) => moveLayer(now, key, to)),
    // For whom, and the picture.
    whom, elsewhere, select,
    /** Stops the FX that is live on `places`. */
    stopOn: async (places: Row["on"]) => { say(await engine.change([{ Do: { TakeFxOut: { from: HAND, on: places } } }], engine.gesture())); },
    /** The rows and columns that he set: those of the FX, else those of the group. */
    grid: createMemo(() => fx().grid ?? group()?.grid),
    /** While the FX is on the stage, it goes from the fixtures before to these, in 1 step of Undo. Those that have another FX there keep it. */
    choose: (ref: Taker) => {
      const [from, wasLive] = untrack(() => [on(), live() !== undefined] as const);
      select([ref]);
      const isMoved = untrack(() => on() !== undefined && !isSame(on(), from) && live() === undefined);
      if (wasLive && isMoved) void toHand([{ Do: { TakeFxOut: { from: HAND, on: from! } } }, { Do: { Give: { to: HAND, values: { rows: [], fx: [untrack(row)] } } } }]);
    },
    /** The light of the FX on its fixtures, as if nothing else plays. */
    topic: (): Topic | undefined => { const to = on(); return to && { light: { Values: { rows: [], fx: [{ on: to, fx: { Own: fx() } }] } }, at: "Now" }; },
    /** The `count` lights fill this number of columns or rows in their order. A group stores it, and for all else the FX stores it. */
    setGrid: async (to: { columns: number } | { rows: number }, count: number) => {
      const now = group();
      if (!now) {
        const across = "columns" in to ? Math.min(to.columns, count) : Math.ceil(count / to.rows);
        return change((before) => ({ ...before, grid: { columns: across, rows: Math.ceil(count / across), cells: [] } }));
      }
      if (fx().grid) change((before) => ({ ...before, grid: undefined }));
      const { name, members } = now;
      const columns = "columns" in to ? Math.min(to.columns, members.length) : Math.ceil(members.length / to.rows);
      const rows = Math.ceil(members.length / columns);
      const step = engine.newStep();
      // The group is 1 row again first, so each cell below it is free.
      const commands: Command[] = [
        { SetGroup: { name, members } }, { SetGroupGrid: { name, columns: null, rows } },
        ...members.flatMap((member, at): Command[] => (at < columns ? [] : [{ MoveInGroup: { name, member, cell: [(at % columns) + 1, Math.floor(at / columns) + 1] } }])),
        { SetGroupGrid: { name, columns, rows: null } },
      ];
      for (const command of commands) { const why = commandError(await engine.command(command, step)); if (why !== undefined) return desk.say(why); }
    },
    /** The light `from` goes to this cell, and the light that was there takes its cell. The FX stores the cell of each light. */
    placeLight: (lights: readonly Light[], from: number, to: number, size: { columns: number; rows: number }) => {
      const cells = cellsOf(lights, fx().grid);
      change((now) => ({ ...now, grid: { ...size, cells: lights.map((light, at): [Light, number] => [light, at === from ? to : cells[at] === to ? cells[from]! : cells[at]!]) } }));
    },
    // On the stage.
    isLive: () => live() !== undefined,
    setLive: (isOn: boolean) => (isOn ? give() : toHand([{ Do: { TakeFxOut: { from: HAND, on: untrack(on) ?? [] } } }])),
    palettes: createMemo(() => engine.picture()?.palettes ?? []),
    // The FX of the show.
    stored: createMemo(() => [...stored()].map(([id, { name, fx: of }]): Stored => ({ id, name, fx: of as Fx }))),
    isStored: () => own() !== undefined, storedName: () => own()?.name, typedName: () => draft().typed, of: () => draft().of,
    /** The FX has work of the operator that no FX of the show has, so a quit loses it. A pattern with nothing changed is no work. */
    isUnstored: () => {
      const now = own();
      if (now) return !isSame(now.fx, fx());
      return draft().typed !== undefined || !isSame(fx(), newFx(fx().layers[0]!.draws));
    },
    usesOf: (id: number) => [...uses().values()].filter((list) => list.includes(id)).length,
    open: (next: Draft) => batch(() => { put({ ...next, fx: structuredClone(next.fx) }); setPicked(undefined); setAdding(false); }),
    fresh: (pattern: Pattern) => batch(() => { put({ of: undefined, fx: newFx(pattern) }); setPicked(undefined); }),
    /** `opens`: the field with the name then has the keyboard. */
    store: async (opens = true) => {
      const { fx: now } = draft();
      const name = shownName();
      const taken = new Set([...stored().values()].map((each) => each.name));
      let free = name;
      for (let number = 2; taken.has(free); number++) free = `${name} ${number}`;
      const drop = holdLetters();
      const reply = await engine.change([{ Put: { new: 1, is: { Fx: { name: free, fx: now } } } }]);
      if (!say(reply) || typeof reply !== "object" || !("Made" in reply)) return drop();
      const { id } = reply.Made.made[0]!;
      await until(() => !engine.ready() || stored().has(id));
      put({ of: id, fx: now }, false);
      forget();
      if (opens) { desk.setOpen("fxPreview", true); setNaming(true); }
      drop();
      desk.say(`Stored: ${free}`);
    },
    replace: async () => {
      const { of, fx: now } = draft();
      if (of !== undefined && say(await engine.change([{ Set: { of: { kind: "Fx", id: of }, to: { fx: now } } }]))) desk.say(`Replaced: ${own()?.name} · In: all cues that use it`);
    },
    /** The name in the field. Only Rename and the field after Store change the name of a stored FX. Else the next Store takes it. */
    rename: async (name: string) => {
      const { of } = draft();
      if (of === undefined || !isNaming()) return void setDraft((now) => ({ ...now, typed: name === untrack(autoName) ? undefined : name }));
      if (say(await engine.change([{ Set: { of: { kind: "Fx", id: of }, to: { name } } }]))) setDraft((now) => ({ ...now, typed: undefined }));
    },
    removeStored: async (id: number) => { if (say(await engine.change([{ Remove: { kind: "Fx", id } }])) && draft().of === id) setDraft((now) => ({ ...now, of: undefined })); },
    favourites, favour: (pattern: Pattern) => { const key = keyOfPattern(pattern); keep(favourites().has(key) ? kept().filter((each) => each !== key) : [...kept(), key]); },
  };
}
export const cssOf = ({ red, green, blue }: CueColour) => `rgb(${red}% ${green}% ${blue}%)`;
