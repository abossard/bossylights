// The fabric of the new window: what a widget can ask, change and do. A widget knows this, the kit and the types, and no other widget.
import { batch, createComputed, createContext, createEffect, createMemo, createSignal, getOwner, on, onCleanup, runWithOwner, untrack, useContext, type Accessor } from "solid-js";
import { createStore, reconcile, unwrap, type SetStoreFunction } from "solid-js/store";
import type { Engine } from "../engine";
import type { Body, MadeType, Panel } from "../engine-api";
import { isDoubleClick } from "../kit/index";
import { createDrawRate } from "../draw-rate";
import { createLights, type FixtureLight } from "../lights";
import { shownFrame } from "../picture";
import { ADDRESS, createHeldAddress, newSettings } from "./address";
import { createAdding, type Picked, type Planned, type Refused, type Size } from "./adding";
import { holdLetters } from "./ahead";
import { createEdit } from "./edit";
import { createFiles, oldFileWords } from "./files";
import { opened } from "./grid";
import { createImporting, type Importing } from "./importing";
import { createIo, type Io } from "./io";
import { createHand, type Ask, type Ghost, type Place, type Target } from "./hand";
import { createKeys } from "./keys";
import { createLayouts } from "./layouts";
import type { Place as Where } from "../stay";
import { isSame } from "./library";
import { typeOf } from "./made";
import { kept, NOTHING, pressed, targetsOf, together, type Selection } from "./selection";
import type { ActionRow, Change, Goal, Subject, Tables } from "./tables";
import { ALL, namesOf, placeOf, refsOf, WORD_OF, type Act, type Answer, type Edit, type FixtureType, type GroupOfNew, type Holdable, type Items, type Kind, type Live, type Mode, type PanelChange, type Ref, type Taker, type Things, type TypeName } from "./things";
import { createShow } from "./today-show";
import { createFx } from "./today-fx";
import { change as send, createLive, createModes, createShowFile, createThings, createTypes, places as placesOf } from "./today";
import { createHeld, cuesOf } from "./today-values";
import { createCueLines } from "./cue-lines";
import { createGuide } from "./guide";
import { createUses } from "./uses";
import { createValues, type Values } from "./values";
import { createWatch, type Topics, type Watch } from "./watch";

/** What Record does on a cell with a cue stack: it adds a cue, or it gives a cue new values. */
export type Recording = "add" | "replace";
export interface Fabric {
  /** The things of a kind, in the order of the show. Each one stays the same object while it changes. */
  all: <K extends Kind>(kind: K) => readonly Things[K][];
  get: <K extends Kind>(ref: Ref<K>) => Things[K] | undefined;
  live: () => Live;
  /** The light of the output, for a widget that shows it. The window asks the engine for it only while such a widget is on the screen, 1 time for all of them. */
  light: () => Light;
  /** What the engine tells with no question for each change: the light of a cue, or what fixtures can do. */
  watch: Watch;
  /** The same, asked 1 time. */
  once: Topics["once"];
  /** What a value goes to: the selected groups, and the selected fixtures that are in none of them. With selected pixels, only these. */
  targets: () => readonly Taker[];
  /** The pixels of the 1 selected panel. `picked`: the selected ones. With none, a value goes to the full panel. */
  pixels: { board: Accessor<Board | undefined>; picked: Accessor<readonly number[]>; pick: (parts: readonly number[]) => void };
  /** The names of these fixtures and groups, one after the other. */
  named: (refs: readonly Ref<"Fixture" | "Group">[]) => string;
  /** The ids of the fixtures of a group, also of the group All. */
  fixturesOf: (group: number) => readonly number[];
  /** The programmer has a value for this fixture, or a value of its own for this group. */
  isHeld: (ref: Ref<"Fixture" | "Group">) => boolean;
  /** How many cues have values or an FX for this group. */
  cuesOf: (group: Ref<"Group">) => number;
  /** The controls of the selected fixtures, and each change of their values. */
  values: Values;
  /** The groups as places for fixtures: `storing` is true while the selected fixtures wait for a press on a group. */
  groups: { place: Place<GroupSpot>; storing: () => boolean; store: () => void; make: () => void; makeOfSelected: () => void };
  /** The thing whose name is open, for example a new group. */
  naming: () => Ref | undefined;
  setNaming: (ref: Ref | undefined) => void;
  /** Record or Replace waits until he presses a cell of the page. */
  recording: Accessor<Recording | undefined>;
  setRecording: (way: Recording | undefined) => void;
  /** Does it now. When it does nothing or the engine refuses it, the window says why. `level`: in percent. */
  act: (act: Act, level?: number) => void;
  /** Changes the show: the edits are 1 step of Undo. New fixtures are selected. When the engine refuses them, the window and the answer say why. */
  change: (edits: readonly Edit[]) => Promise<Answer>;
  /** Does a change of the selected things, asks before it when it takes much away, and says what it did. */
  apply: (change: Change) => void;
  /** The fixtures get this type and this mode. The window says how many have a new address. */
  setMode: (fixtures: readonly Ref<"Fixture">[], type: TypeName, mode: string) => Promise<Answer>;
  /** The part of the desk that `make` makes, for example what the layout Show asks the engine. It is made 1 time, and all widgets and actions share it. */
  part: <T>(make: (engine: Engine, desk: Fabric) => T) => T;
  /** The number of the page that shows at the start. */
  firstPage: number;
  /** Goes to a field, and opens its widget. */
  openField: (goal: Goal) => void;
  /** The window says this. Nothing says nothing. A calculation is for a text that stays only while it is true. */
  say: (text: string | (() => string | undefined) | undefined) => void;
  selected: <K extends Holdable>(kind: K) => readonly Ref<K>[];
  /** Selects these things in place of the ones before. */
  select: (kind: Holdable, ids: readonly number[]) => void;
  /** A list that a widget shows: Command A selects its things when he works there. */
  offer: (list: List) => void;
  /** The frame came to a thing: it is selected. When it is one of the selected things, they all stay selected. */
  reach: (ref: Ref<Holdable>) => void;
  /**
   * The mouse goes down on a thing: it is selected, and a drag holds each selected thing. Shift selects the row from the last press, and Command 1 more.
   * `row` has the things as the widget shows them, one after the other. `grabbed` is where in its things the operator took it. With none, no drag starts.
   */
  hold: (ref: Ref<Holdable>, event: PointerEvent, how: { row: readonly Ref[]; grabbed?: number }) => void;
  /** A double press on a thing in a list. The first press selected only this one: when it was 1 of more, all of them are selected again. */
  holdTwice: (ref: Ref<Holdable>) => void;
  /** The mouse goes down on a type of the library or on the pixel panel: it is selected, and a drag holds new fixtures of it. */
  holdNew: (what: FixtureType | "panel", event: PointerEvent, mode?: number) => void;
  /** A widget where things can go. It gives what the widget shows of the held things. */
  target: <Spot extends string | number>(target: Target<Spot>) => Accessor<Ghost<Spot> | undefined>;
  /** He presses a spot with nothing in his hand, or beside each spot: no thing is selected, and the next new things go to this spot. */
  choose: <Spot extends string | number>(place: Place<Spot>, spot: Spot | undefined) => void;
  chosen: <Spot extends string | number>(place: Place<Spot>) => Spot | undefined;

  /** The fixture types that he made, with their channels. */
  made: () => readonly MadeType[];
  /** The types that he made, then all types of the library, in the order of the engine. */
  types: () => readonly FixtureType[];
  /** The modes of a type, as soon as the engine told them. A type that is not in the library has none. */
  modes: (type: TypeName) => readonly Mode[] | undefined;
  /** What the actions work on: the selected things of a kind, or the selected type. */
  subject: () => Subject;
  /** The selected type of the library with its mode, or the pixel panel. */
  picked: () => Picked | undefined;
  pick: (what: FixtureType | "panel", mode?: number) => void;
  /** The types that he added last. */
  recent: () => readonly TypeName[];
  /** The pixel panel that he would add, and why its size does not fit. */
  newPanel: {
    panel: () => Panel;
    size: () => Size;
    fault: () => { columns?: string; rows?: string };
    setSize: (part: Partial<Size>) => void;
    change: (to: PanelChange) => void;
  };
  /** How many he would add, as he typed it. */
  quantity: () => string;
  group: () => GroupOfNew;
  setGroup: (group: GroupOfNew) => void;
  /** The number of the first new fixture. */
  number: () => number;
  setNumber: (number: number) => void;
  /** Adds new fixtures of the selected type, at the chosen spot or at the first free one. */
  add: () => void;
  /** Where they would go now, while the actions work on the type. */
  planned: () => Planned | undefined;
  /** The text in the field Address for new fixtures, and why Add cannot use it. */
  newAddress: { typed: () => string | undefined; type: (text: string) => void; refused: () => Refused | undefined };
  /** The patch that comes in from a table. */
  importing: Importing;
  /** The inputs, the outputs and the MIDI controller. */
  io: Io;
  /** The names of the widgets that the layout shows, without the collapsed ones. */
  inView: () => readonly string[];
  /** Whether the layout shows this widget, and it is not collapsed. */
  isOpen: (widget: string) => boolean;
  /** Opens a collapsed widget of the layout, or collapses it. A widget that the layout does not have stays away. */
  setOpen: (widget: string, open: boolean) => void;
  /** Shows a layout that has this widget, and opens the widget there. It stays in the layout of now when this one has it. */
  goTo: (widget: string) => void;
  /** The dialog Settings. */
  settings: { isOpen: Accessor<boolean>; setOpen: (open: boolean) => void };
}

/** The fixtures of the rig with their bodies, and what each one shows. Until the engine told the light of now, no fixture has light. */
export interface Light {
  bodies: Accessor<readonly Body[]>;
  lights: Accessor<ReadonlyMap<number, FixtureLight>>;
  /** Hears the time of each picture of the rig in ms, for the load. */
  drew: (time: number) => void;
}

/** The grid of a pixel panel. */
export interface Board {
  fixture: number;
  columns: number;
  rows: number;
}

/** Where fixtures go into a group: its id, or a new one. */
export type GroupSpot = number | "new";

/** The things of a list, as a widget shows them now. */
export interface List {
  kind: Holdable;
  element: () => Element | undefined;
  row: () => readonly Ref[];
}

/** A list of the show, which keeps each thing that did not change. */
function createList<T extends { id: number }>(list: Accessor<T[]>): Accessor<readonly T[]> {
  const [store, setStore]: [{ list: T[] }, SetStoreFunction<{ list: T[] }>] = createStore<{ list: T[] }>({ list: [] });
  createComputed(() => setStore("list", reconcile(list(), { key: "id" })));
  return () => store.list;
}

const NO_LIGHT: ReadonlyMap<number, FixtureLight> = new Map();
/** The light of the output for all widgets, and the frame of the engine that the window shows, with its light. */
function createOutputLight(engine: Engine) {
  const { count, use } = createUses();
  const { lights, bodies, cells } = createLights(engine, () => count() > 0);
  const { drew } = createDrawRate(engine, () => "2D", () => count() > 0);
  const now = createMemo(() => (cells().some((frame) => frame !== undefined) ? lights() : NO_LIGHT));
  const drawnFrame = createMemo<number | undefined>((was) => {
    const picture = engine.picture()?.state.frame;
    return picture === undefined ? was : (shownFrame(picture, cells()) ?? was);
  });
  return { drawnFrame, light: (): Light => { use(); return { bodies, lights: now, drew }; } };
}

/** The fabric for 1 show. `first`: the layout and the page that show at the start. */
export function createFabric(engine: Engine, tables: Tables, first?: Where) {
  // `part` comes later, and each use of these steps comes after it.
  const { live, act: sendAct } = createLive(engine, () => part(createFx).history);
  const things = createThings(engine);
  const lists: { [K in Kind]: Accessor<readonly Things[K][]> } = { Fixture: createList(things.Fixture), Group: createList(things.Group), Output: createList(things.Output), Screen: createList(things.Screen) };
  const { drawnFrame, light } = createOutputLight(engine);
  const all: Fabric["all"] = (kind) => lists[kind]();
  const get: Fabric["get"] = ({ kind, id }) => all(kind).find((thing) => thing.id === id);

  // What the window says goes with the next press, and when it is no longer true.
  const [words, setWords] = createSignal<() => string | undefined>(() => undefined);
  const said = createMemo(() => words()());
  const say = (text: () => string | undefined) => setWords(() => text);
  /** The places in the dock that show what the window says. With none, the line at the top shows it. */
  const { count: places, use: showsSaid } = createUses();

  const act: Fabric["act"] = (what, level) => {
    if (what === "Tap" && live.tempoFrom !== undefined) return showTempoSource(live.tempoFrom);
    if (live.off(what) !== undefined) return say(() => live.off(what));
    void sendAct(what, level).then((error) => error !== undefined && say(() => error));
  };

  /** What he selected last: the line names it, and the actions work on it. */
  const [subject, setSubject] = createSignal<Subject>("Fixture");
  // The ids of the selected things. A thing that goes is no longer selected, also when Undo brings it back.
  const [selections, setSelections] = createSignal<Partial<Record<Holdable, Selection>>>({});
  const selectionOf = (kind: Holdable) => selections()[kind] ?? NOTHING;
  const keep = (kind: Holdable, next: Selection) => setSelections((before) => ({ ...before, [kind]: next }));
  for (const kind of Object.keys(WORD_OF) as Holdable[]) {
    createComputed(() => {
      const there = new Set(all(kind).map(({ id }) => id));
      keep(kind, kept(untrack(() => selectionOf(kind)), (id) => there.has(id) || (kind === "Group" && id === ALL.id)));
    });
  }
  const selected: Fabric["selected"] = (kind) => selectionOf(kind).ids.map((id) => ({ kind, id }));
  const fixturesOf: Fabric["fixturesOf"] = (id) => (id === ALL.id ? all("Fixture").filter(({ form }) => form !== "Hazer").map((fixture) => fixture.id) : (get({ kind: "Group", id })?.fixtures ?? []));
  const rig = () => ({ Fixture: selectionOf("Fixture"), Group: selectionOf("Group") });
  const board = createMemo((): Board | undefined => {
    const { Fixture, Group } = rig();
    const own = Fixture.ids.length === 1 && Group.ids.every((id) => fixturesOf(id).length > 0) ? engine.picture()?.patch.find(({ fixture }) => fixture === Fixture.ids[0]) : undefined;
    return own?.panel ? { fixture: own.fixture, columns: own.panel.columns, rows: own.panel.rows } : undefined;
  }, undefined, { equals: (was, now) => JSON.stringify(was) === JSON.stringify(now) });
  const [marked, setMarked] = createSignal<readonly number[]>([]);
  const picked = createMemo(() => { const { columns = 0, rows = 0 } = board() ?? {}; return marked().filter((pixel) => { const { column, row } = placeOf(pixel); return column < columns && row < rows; }); });
  const targets = createMemo((): Taker[] => (picked().length > 0 ? [{ kind: "Fixture", id: board()!.fixture, parts: picked() }] : targetsOf(rig(), fixturesOf)), [], { equals: (was, now) => JSON.stringify(was) === JSON.stringify(now) });
  const nameOf = (group: Ref<"Group">) => get(group)?.name ?? "";
  /** `more`: he added to the selection from before, or took from it. */
  const select = (kind: Holdable, next: Selection, more = false) => batch(() => {
    setMarked([]);
    if (kind === "Fixture" || kind === "Group") setSelections((before) => ({ ...before, ...together(rig(), kind, next, more, fixturesOf) }));
    else keep(kind, next);
    // A group is selected with its fixtures, and the actions for fixtures work on these.
    setSubject(kind === "Group" ? "Fixture" : kind);
    if (next.ids.length > 0) hand.choose(ADDRESS, undefined);
    holdAgain();
  });

  const failed = (error: unknown) => {
    console.error(error);
    hand.end();
    edit.end();
    files.setOpen(false);
    say(() => "This action failed.");
  };
  /** An error border catches no fault in an event: this does, and the window says it. */
  const guarded = <A extends unknown[]>(handle: (...args: A) => void) => (...args: A) => {
    try {
      handle(...args);
    } catch (error) {
      failed(error);
    }
  };
  const change: Fabric["change"] = async (edits) => {
    const answer = await send(engine, edits, nameOf);
    const { why } = answer;
    const made = (kind: Kind) => (answer.made ?? []).filter((ref) => ref.kind === kind).map(({ id }) => id);
    const fixtures = made("Fixture");
    if (why !== undefined) say(() => why);
    else if (fixtures.length > 0) {
      const made = fixtures.flatMap((id) => { const { name, at } = untrack(() => get({ kind: "Fixture", id })) ?? {}; return name !== undefined && at ? [{ name, at: `${at.universe}/${at.address}` }] : []; });
      const [first, last] = [made[0], made.at(-1)];
      const isCopy = edits.some((edit) => "Do" in edit && "Copy" in edit.Do);
      if (first && last) say(() => { const names = namesOf(made.map(({ name }) => name)); return `${isCopy ? "Copied" : "Added"} ${/ fixtures$/.test(names) ? names : `the ${made.length === 1 ? "fixture" : "fixtures"} ${names}`} at ${first === last ? first.at : `${first.at} to ${last.at}`}`; });
    }
    if (fixtures.length > 0) batch(() => {
      select("Fixture", { ids: fixtures });
      workInFixtures();
      adding.added();
    });
    return { ...answer, made: [...fixtures.map((id) => ({ kind: "Fixture" as const, id })), ...made("Group").map((id) => ({ kind: "Group" as const, id }))] };
  };
  /** The change that waits for a second press, and the one that the press before asked for. */
  const [asked, setAsked] = createSignal<Change | ActionRow>();
  let answered: Change | ActionRow | undefined;
  const apply = guarded((what: Change) => {
    const refs = selected("Fixture");
    if ((answered !== what || isDoubleClick()) && what.asks?.(refs, { all, get })) return void setAsked(() => what);
    const edits = what.edits(refs, { all, get });
    if (edits.length === 0) return say(() => what.none);
    changeAndSay(refs, edits, what.did).catch(failed);
  });
  /** Does the edits of these fixtures, and says what they did. */
  const changeAndSay = async (refs: readonly Ref<"Fixture">[], edits: readonly Edit[], did: Change["did"]) => {
    // The store changes its things in their place, so `did` gets copies.
    const before = refs.flatMap((ref) => { const thing = get(ref); return thing ? [structuredClone(unwrap(thing))] : []; });
    const answer = await change(edits);
    if (answer.why === undefined && did) say(() => did(before, { all, get }));
    return answer;
  };
  const setMode: Fabric["setMode"] = (fixtures, type, mode) => changeAndSay(fixtures, [{ Do: { ChangeType: { fixtures, type, mode } } }], newSettings);
  /** The operator presses something: what the window said about the press before goes. */
  const next = () => {
    answered = asked();
    setAsked(undefined);
    say(() => undefined);
    files.next();
    hand.next();
  };
  const file = createShowFile(engine);
  const files = createFiles({ file, held: () => !!live.holds, failed });
  const [isSettings, setSettings] = createSignal(false);
  const settings = { isOpen: isSettings, setOpen: (open: boolean) => { setSettings(open); } };
  createEffect(on(file.oldFile, (name) => name !== undefined && say(() => oldFileWords(name)), { defer: true }));
  const ask: Ask = { get, places: (items, from) => placesOf(engine, items, from) };
  const hand = createHand({ ask, change, say: (text) => say(() => text), next, guarded, failed });
  createEffect(on(engine.ready, (ready) => ready || hand.end()));
  const adding = createAdding({ hand, ask, isUsed: () => subject() === "Type", patch: things.Fixture, types: () => types(), failed });
  const address = createHeldAddress({ hand, ask, patch: things.Fixture, failed });

  const topics = createWatch(engine);
  const { watch, once } = topics;
  const values = createValues({ engine, topics, targets, nameOf, inAll: () => fixturesOf(ALL.id), say: (text) => say(() => text), failed, cueLines: () => part(createCueLines), fixturesOf: (group) => fixturesOf(group) });
  const held = createHeld(engine);
  const isHeld: Fabric["isHeld"] = ({ kind, id }) => (kind === "Fixture" ? held().fixtures.has(id) : held().groups.has(nameOf({ kind: "Group", id })));
  const [naming, setNaming] = createSignal<Ref>();
  const [recording, setRecording] = createSignal<Recording>();
  /** Fixtures go into a group. The engine gives a new group a free name, and this name is open. */
  const GROUPS: Place<GroupSpot> = {
    name: "groups in the widget Selection", takes: "Fixture",
    room: async (_, at = "new") => ({ at }),
    edits: (items, at) => {
      const fixtures = refsOf(items) ?? [];
      return at === "new" ? [{ Put: { kind: "Group", is: { fixtures: fixtures.map(({ id }) => id) } } }] : [{ Do: { Join: { fixtures, group: { kind: "Group", id: at } } } }];
    },
    put: async (items, at) => {
      const drop = at === "new" ? holdLetters() : undefined;
      const answer = await change(GROUPS.edits(items, at, ask));
      const id = at === "new" ? answer.made?.find(({ kind }) => kind === "Group")?.id : at;
      if (answer.why === undefined && id !== undefined) batch(() => {
        select("Group", { ids: [id], from: id });
        if (at === "new") setNaming({ kind: "Group", id });
      });
      else drop?.();
      return answer;
    },
  };
  const isStoring = () => hand.waitsTo(GROUPS);
  /** The selected fixtures wait for a press on a group. With none, there is nothing to store. `again`: he selected others while they wait. */
  const storeGroup = (again = false) => {
    const refs = selected("Fixture");
    if (refs.length === 0 || (isStoring() && !again)) return hand.end();
    hand.waitTo(GROUPS, { refs });
  };
  /** A new group with the fixtures that wait for it. While none wait, it is empty: he can set its values before it has a fixture. */
  const makeGroup = guarded(() => {
    if (isStoring()) return void hand.type(GROUPS, "new").catch(failed);
    select("Fixture", NOTHING);
    hand.land(GROUPS, () => ({ items: { refs: [] }, spot: "new" })).catch(failed);
  });
  /** A new group with the selected fixtures. With none, it is empty. */
  const makeOfSelected = guarded(() => { hand.land(GROUPS, () => ({ items: { refs: selected("Fixture") }, spot: "new" })).catch(failed); });
  const named: Fabric["named"] = (refs) => namesOf(refs.map((ref) => (ref.kind === "Group" && ref.id === ALL.id ? "All" : (get(ref)?.name ?? ""))), [...new Set(refs.map(({ kind }) => `${WORD_OF[kind]}s`))].sort().reverse().join(" and "));

  const itemsOf = ({ on: of, does }: ActionRow): Items | undefined => {
    if (of === "Type") return adding.items();
    if (of === "own") return undefined;
    const refs = selected(of);
    if (refs.length === 0) return undefined;
    return does === "copy" ? { copies: refs, quantity: Number(adding.quantity()) } : { refs };
  };
  /** He selects something else while he holds: he holds this now. */
  const holdAgain = () => {
    if (hand.isHeld() && hand.waitsTo(GROUPS)) return storeGroup(true);
    const row = waits();
    const items = hand.isHeld() && row?.on === subject() ? itemsOf(row) : undefined;
    if (items) hand.wait(items);
  };
  const made = createMemo(() => engine.picture()?.types ?? []);
  const ofLibrary = createTypes(engine);
  const types = createMemo(() => [...made().map(typeOf), ...ofLibrary()]);
  const pick: Fabric["pick"] = (what, mode) => batch(() => {
    adding.pick(what, mode);
    setSubject("Type");
    holdAgain();
  });
  const reach: Fabric["reach"] = ({ kind, id }) => {
    if (keys.frame.how() === "row") {
      const list = [...offered].find((each) => each.kind === kind && each.element()?.contains(document.activeElement));
      return select(kind, pressed(selectionOf(kind), id, "row", list?.row().map((each) => each.id) ?? []), true);
    }
    const isThere = selectionOf(kind).ids.includes(id); select(kind, isThere ? selectionOf(kind) : { ids: [id], from: id }, isThere);
  };
  const choose: Fabric["choose"] = (place, spot) => {
    if (subject() === place.takes) select(place.takes, NOTHING);
    hand.choose(place, spot);
  };
  /** The things of the last 2 presses, each with the selection from before it. */
  let presses: readonly { ref: Ref<Holdable>; was: Selection }[] = [];
  const holdTwice: Fabric["holdTwice"] = guarded((ref) => {
    const [first] = presses;
    if (first?.ref.kind === ref.kind && first.ref.id === ref.id && first.was.ids.includes(ref.id)) select(ref.kind, first.was);
  });
  const hold: Fabric["hold"] = guarded((ref, event, { row, grabbed }) => {
    if (event.button !== 0) return;
    const was = selectionOf(ref.kind);
    presses = [...presses.slice(-1), { ref, was }];
    const how = event.shiftKey ? "row" : event.metaKey ? "more" : "only";
    const press = () => select(ref.kind, pressed(was, ref.id, how, row.map(({ id }) => id)), how !== "only");
    // A press on 1 of some selected things can be the start of a drag of all of them, so it selects this one only when the mouse comes up.
    const waits = how === "only" && was.ids.includes(ref.id);
    if (waits) select(ref.kind, was, true);
    else press();
    if (grabbed === undefined) return waits && press();
    if (ref.kind === "Fixture" && selectionOf(ref.kind).ids.includes(ref.id)) hand.down(event, { refs: selected("Fixture") }, () => waits && press(), grabbed);
  });
  const holdNew: Fabric["holdNew"] = guarded((what, event, mode) => {
    if (event.button !== 0) return;
    pick(what, mode);
    const items = adding.items();
    if (items) hand.down(event, items, () => {});
    else say(adding.off);
  });
  const add: Fabric["add"] = guarded(() => (adding.offAdd() === undefined ? adding.add() : say(adding.offAdd)));

  const layouts = createLayouts(engine, { tables, screens: () => all("Screen"), say: (text) => say(() => text), act: sendAct, first: first?.layout });
  const edit = createEdit({ tables, layouts, say: (text) => say(() => text), guarded, failed });
  // What he holds belongs to the layout where he took it, and Edit layout to the one that he edits.
  createEffect(on(createMemo(() => layouts.now().key), () => { hand.end(); edit.leave(); setRecording(undefined); }, { defer: true }));
  createEffect(() => { if (edit.editing()) untrack(hand.end); });
  // 1 menu is open at a time: the File menu and Settings close a menu of the top bar or of the dock.
  createEffect(() => { if (files.isOpen() || settings.isOpen()) edit.close(); });

  /** The widget with actions that he used last. A new layout starts with its largest one. */
  const [used, setUsed] = createSignal<number>();
  createEffect(on(() => layouts.now().key, () => setUsed(undefined), { defer: true }));
  const mainPlaced = createMemo(() => {
    const lined = opened(layouts.now().layout).flatMap((placed) => { const row = tables.widgets[placed.widget]; return row?.line ? [{ ...placed, row }] : []; });
    const sizeOf = ({ at: [, , columns, rows] }: (typeof lined)[number]) => columns * rows;
    return (lined.find(({ key }) => key === used()) ?? lined.find(({ row }) => row.leads) ?? lined.reduce<(typeof lined)[number] | undefined>((most, each) => (most && sizeOf(most) >= sizeOf(each) ? most : each), undefined));
  });
  const main = () => mainPlaced()?.row;
  /** The widget that leads this layout, if one does. */
  const lead = createMemo(() => opened(layouts.now().layout).map(({ widget }) => tables.widgets[widget]).find((row) => row?.leads));
  /** He works in this widget of the layout: the line shows its actions. A widget with no actions leaves the line as it is. */
  const use = (key: number, widget: string) => {
    const leads = lead()?.leads;
    const { line, joins } = tables.widgets[widget] ?? {};
    const isJoined = joins !== undefined && opened(layouts.now().layout).some((placed) => tables.widgets[placed.widget]?.line === joins);
    if (line && !isJoined && !(leads?.spares.includes(widget) && leads.isBusy(names))) setUsed(key);
  };
  const line = createMemo(() => {
    const [now, leader] = [mainPlaced(), lead()];
    const isBeside = now !== undefined && leader?.leads?.spares.includes(now.widget);
    return [...(isBeside ? tables.actions.filter((row) => row.line === leader?.line && "beside" in row) : []), ...tables.actions.filter((row) => row.line === now?.row.line)];
  });
  const actionsOf = (rows: Tables["actions"]) => rows.flatMap((row) => ("field" in row ? [] : [row]));
  const actions = createMemo(() => actionsOf(line()));
  const leading = createMemo(() => { const of = lead()?.line; return of === undefined ? [] : actionsOf(tables.actions.filter((row) => row.line === of)); });
  /** The action that waits for a press on a spot. */
  const waits = createMemo(() => {
    const items = hand.waits();
    const does = items && ("copies" in items ? "copy" : "hold");
    return items && actions().find((row) => row.does === does && (row.on === "Type") === "new" in items);
  });
  /** Why an action does nothing now. The type can be selected beside fixtures, but the line names only 1 of them: then the actions for fixtures wait for a press on one. */
  const offOf = (row: ActionRow): string | undefined => {
    if (row.on === "own") return row.off(names);
    const { on: of, does } = row;
    if (of === "Type" && does !== "change type") return does === "add" ? adding.offAdd() : adding.off();
    const picked = adding.picked();
    if (of === "Type" && !picked) return adding.off();
    const [kind, least] = of === "Type" ? (["Fixture", 1] as const) : [of, row.least ?? 1];
    const count = selected(kind).length;
    if (count === 0) return `Select a ${WORD_OF[kind]}`;
    if (of === "Type") return picked === "panel" ? "Add a pixel panel as a new fixture" : undefined;
    if (subject() !== of) return `Select ${WORD_OF[of]}s in the ${ADDRESS.name} first`;
    if (count < least) return `Select ${least} or more ${WORD_OF[of]}s`;
    if (does === "copy") return adding.offQuantity();
    if (typeof does === "object" && "goal" in does && !keys.widgetWith(does.goal)) return "Add the widget Fixture details to this screen";
    return undefined;
  };
  /** The selected fixtures get the selected type, and the actions then work on them. */
  const changeType = () => {
    const picked = adding.picked();
    if (!picked || picked === "panel") return;
    const { type, mode } = picked;
    const { name } = type.modes[mode]!;
    const others = selected("Fixture").filter((ref) => { const now = get(ref); return now && !(isSame(now.type, type) && now.mode === name); });
    if (others.length === 0) return say(() => "The fixtures have this type and this mode");
    setMode(others, type, name).then(({ why }) => { if (why === undefined) batch(() => { setSubject("Fixture"); workInFixtures(); }); }).catch(failed);
  };
  const run = guarded((row: ActionRow) => {
    if (offOf(row) !== undefined) return say(() => offOf(row) && `${row.name}: ${offOf(row)}`);
    if (row.on === "own") {
      if ((answered !== row || isDoubleClick()) && row.asks?.(names)) return void setAsked(() => row);
      return row.does(names);
    }
    if (row.does === "add") return add();
    if (row.does === "change type") return changeType();
    if (typeof row.does === "object") return "goal" in row.does ? void keys.toGoal(row.does.goal) : apply(row.does);
    const items = itemsOf(row);
    const typed = address.room();
    if (waits() === row && typed && "at" in typed) address.put().catch(failed);
    else if (waits() === row || !items) hand.end();
    else hand.wait(items);
  });

  const offered = new Set<List>();
  const offer = (list: List) => {
    offered.add(list);
    onCleanup(() => offered.delete(list));
  };
  /** The new or the changed fixtures are selected, so he works in their list now and no longer in the library. */
  const workInFixtures = () => keys.frame.workIn([...offered].find(({ kind }) => kind === "Fixture")?.element());
  const selectAll = () => {
    const list = [...offered].find(({ element }) => keys.frame.isUsed(element())) ?? [...offered][0];
    if (list) select(list.kind, { ids: list.row().map(({ id }) => id) });
  };
  const keys = createKeys({ main: () => mainPlaced()?.widget, files, tables, layouts, edit, hand, actions, leading, subject, offOf, run, act, asked, settings, selectAll, selectNone: () => { if (recording()) setRecording(undefined); else if (!io.escape()) select("Fixture", NOTHING); }, next, guarded, closeStart: () => guide.close() });

  const io = createIo(engine, {
    say: (text) => say(() => text), tell: say, failed, how: () => keys.frame.how(),
    layoutName: (text) => layouts.ofText(text)?.name ?? "Removed screen",
    layoutsNow: () => layouts.list().map((row) => ({ name: row.name, text: layouts.textOf(row) })),
  });
  const placed = (widget: string) => layouts.now().layout.widgets.find((each) => each.widget === widget);
  const isOpen: Fabric["isOpen"] = (widget) => { const found = placed(widget); return found !== undefined && !found.closed; };
  const setOpen: Fabric["setOpen"] = (widget, open) => {
    const found = placed(widget);
    if (found && isOpen(widget) !== open) edit[open ? "expand" : "collapse"](found.key);
  };
  const goTo: Fabric["goTo"] = (widget) => {
    const row = placed(widget) ? layouts.now() : layouts.list().find(({ layout }) => layout.widgets.some((each) => each.widget === widget));
    if (row) edit.show(row.key);
    setOpen(widget, true);
    const found = placed(widget);
    if (found) use(found.key, widget);
    keys.frame.workIn(document.querySelector(`[data-widget="${widget}"]`) ?? undefined);
  };

  /** Tap sets no tempo while the input `from` gives it: I/O shows this input. */
  const showTempoSource = (from: string) => {
    goTo("inputs");
    io.choose({ is: "input", id: from === "Audio" ? "audio" : "virtualdj" });
    say(() => `${from} is the tempo source${engine.picture()?.open_song.perform ? " while PERFORM is on" : ". Select Off to use Tap"}`);
  };

  const importing = createImporting({ types, fixtures: things.Fixture, change, say: (text) => say(() => text), showDetails: () => goTo("details"), failed });

  const owner = getOwner();
  const parts = new Map<unknown, unknown>();
  const part = <T,>(make: (engine: Engine, desk: Fabric) => T): T => {
    if (!parts.has(make)) parts.set(make, runWithOwner(owner, () => make(engine, names)));
    return parts.get(make) as T;
  };
  const names: Fabric = { firstPage: first?.page ?? 1, part, openField: (goal) => void keys.toGoal(goal), all, get, watch, once, targets, pixels: { board, picked, pick: setMarked }, named, fixturesOf, isHeld, cuesOf: (group) => cuesOf(engine.picture(), group.id), values, naming, setNaming, recording, setRecording, groups: { place: GROUPS, storing: isStoring, store: storeGroup, make: makeGroup, makeOfSelected }, live: () => live, light, act, change, apply, setMode, say: (text) => { if (text !== undefined) say(typeof text === "function" ? text : () => text); }, selected, select: (kind, ids) => select(kind, { ids }), offer, modes: createModes(engine), subject, reach, hold, holdTwice, holdNew, target: hand.target, choose, chosen: hand.chosenIn, made, types, picked: adding.picked, pick, recent: adding.recent, newPanel: { panel: adding.panel, size: adding.size, fault: adding.fault, setSize: adding.setSize, change: adding.changePanel }, quantity: adding.quantity, group: adding.group, setGroup: adding.setGroup, number: adding.number, setNumber: adding.setNumber, add, planned: adding.planned, newAddress: { typed: adding.typed, type: adding.setTyped, refused: adding.refused }, importing, io, settings, inView: () => opened(layouts.now().layout).map(({ widget }) => tables.widgets[widget]?.name ?? widget), isOpen, setOpen, goTo };
  // The controller and the window show the same place: `turn` counts each press on the controller that opens a layout or a page. The first picture shows none.
  const show = part(createShow);
  const [seen, setSeen] = createSignal<number>();
  createEffect(on(() => engine.picture()?.controller.turn, (turn, before) => {
    const to = untrack(engine.picture)?.controller;
    if (turn !== undefined && before !== undefined && turn > before && to) {
      const row = untrack(() => layouts.ofText(to.layout));
      show.followPage(to.page);
      if (row && row.key !== untrack(layouts.now).key) edit.show(row.key);
      if (!row && to.layout !== "") say(() => "The screen of this control was removed");
    }
    setSeen(turn);
  }));
  // A layout with its own page opens with it.
  const shownLayout = createMemo(() => layouts.now().key);
  const ownPage = createMemo(() => { const { page, widgets } = layouts.now().layout; return widgets.some(({ widget }) => widget === "page") ? show.pages().find(({ id }) => id === page)?.id : undefined; });
  createEffect(on([shownLayout, ownPage], ([, id]) => { if (id !== undefined) show.followPage(id); }));
  createEffect(() => {
    const [turn, page] = [seen(), show.page()?.id];
    if (engine.ready() && turn !== undefined && page !== undefined) void engine.showPlace({ layout: layouts.textOf(layouts.now()), page, programs: layouts.now().layout.controller === "programmer", turn });
  });
  // A control of the controller can refuse Record: the window says why.
  createEffect(on(() => engine.picture()?.controller.refused, (count, before) => {
    if (count !== undefined && before !== undefined && count > before) say(() => "The Programmer is empty. Set a value or add an FX first.");
  }));
  // A pad that sends in the other mode of its controller does nothing: the window says how to leave the mode.
  createEffect(on(() => engine.picture()?.controller.other_mode, (count, before) => {
    if (count !== undefined && before !== undefined && count > before) say(() => untrack(engine.picture)!.controller.other_mode_says);
  }));
  // The controller and the window have 1 selection: `selected` counts each change that a control or a button of a page made.
  const [seenSelected, setSeenSelected] = createSignal<number>();
  createEffect(on(() => engine.picture()?.controller.selected, (count, before) => {
    const to = untrack(engine.picture)?.programmer;
    if (count !== undefined && before !== undefined && count > before && to) untrack(() => {
      const group = all("Group").find(({ name }) => name === to.group);
      select(group ? "Group" : "Fixture", group ? { ids: [group.id], from: group.id } : { ids: to.fixtures });
    });
    setSeenSelected(count);
  }));
  /** 1 selected group has its name, because a value of it is also for the fixtures that come into it later. */
  const selection = createMemo(() => {
    const { Fixture, Group } = rig();
    const [id, ...more] = Group.ids;
    const isAlone = id !== undefined && more.length === 0 && Fixture.ids.every((each) => fixturesOf(id).includes(each));
    return { fixtures: [...Fixture.ids], group: (isAlone && id !== ALL.id && get({ kind: "Group", id })?.name) || null };
  }, undefined, { equals: (was, now) => JSON.stringify(was) === JSON.stringify(now) });
  createEffect(() => { const seen = seenSelected(); if (engine.ready() && seen !== undefined) void engine.showSelection({ ...selection(), seen }); });
  const guide = createGuide(engine, { fabric: names, tables, layouts, edit });
  return { ...names, ...keys, address, guide, tables, layouts, edit, failed, guarded, main, use, line, actions, leading, subject, offOf, run, waits, asked, file, files, hand, setQuantity: adding.setQuantity, offQuantity: adding.offQuantity, said, places, showsSaid, drawnFrame };
}

/** What the parts of the fabric know. A widget sees only `Fabric`. */
export type Inside = ReturnType<typeof createFabric>;

export const FabricContext = createContext<Inside>();
export const useInside = (): Inside => useContext(FabricContext)!;
export const useFabric = (): Fabric => useInside();
