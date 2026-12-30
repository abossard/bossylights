// The fabric of the new window: what a widget can ask, change and do. A widget knows this, the kit and the types, and no other widget.
import { batch, createComputed, createContext, createEffect, createMemo, createSignal, on, onCleanup, untrack, useContext, type Accessor } from "solid-js";
import { createStore, reconcile, unwrap, type SetStoreFunction } from "solid-js/store";
import type { Engine } from "../engine";
import type { Body, Panel } from "../engine-api";
import { createLights, type FixtureLight } from "../lights";
import { shownFrame } from "../picture";
import { ADDRESS } from "./address";
import { createAdding, type Picked, type Planned, type Size } from "./adding";
import { createEdit } from "./edit";
import { createFiles, oldFileWords } from "./files";
import { opened } from "./grid";
import { createImporting, type Importing } from "./importing";
import { createHand, type Ask, type Ghost, type Place, type Target } from "./hand";
import { createKeys } from "./keys";
import { createLayouts } from "./layouts";
import { isSame } from "./library";
import { kept, NOTHING, pressed, type Selection } from "./selection";
import type { ActionRow, Change, Subject, Tables } from "./tables";
import { WORD_OF, type Act, type Answer, type Edit, type FixtureType, type Holdable, type Items, type Kind, type Live, type Mode, type PanelChange, type Ref, type Things, type TypeName } from "./things";
import { change as send, createLive, createModes, createShowFile, createThings, createTypes, freePlace } from "./today";

export interface Fabric {
  /** The things of a kind, in the order of the show. Each one stays the same object while it changes. */
  all: <K extends Kind>(kind: K) => readonly Things[K][];
  get: <K extends Kind>(ref: Ref<K>) => Things[K] | undefined;
  live: () => Live;
  /** The light of the output, for a widget that shows it. The window asks the engine for it only while such a widget is on the screen, 1 time for all of them. */
  light: () => Light;
  /** Does it now. When it does nothing or the engine refuses it, the window says why. `level`: in percent. */
  act: (act: Act, level?: number) => void;
  /** Changes the show: the edits are 1 step of Undo. New fixtures are selected. When the engine refuses them, the window and the answer say why. */
  change: (edits: readonly Edit[]) => Promise<Answer>;
  /** Does a change of the selected things, asks before it when it takes much away, and says what it did. */
  apply: (change: Change) => void;
  /** The window says this. Nothing says nothing. */
  say: (text: string | undefined) => void;
  selected: (kind: Holdable) => readonly Ref<Holdable>[];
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
  /** The mouse goes down on a type of the library or on the pixel panel: it is selected, and a drag holds new fixtures of it. */
  holdNew: (what: FixtureType | "panel", event: PointerEvent, mode?: number) => void;
  /** A widget where things can go. It gives what the widget shows of the held things. */
  target: <Spot extends string | number>(target: Target<Spot>) => Accessor<Ghost<Spot> | undefined>;
  /** He presses a spot with nothing in his hand, or beside each spot: no thing is selected, and the next new things go to this spot. */
  choose: <Spot extends string | number>(place: Place<Spot>, spot: Spot | undefined) => void;
  chosen: <Spot extends string | number>(place: Place<Spot>) => Spot | undefined;

  /** All types of the library, in the order of the engine. */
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
  /** The group that new fixtures go into. */
  group: () => Ref<"Group"> | undefined;
  setGroup: (group: Ref<"Group"> | undefined) => void;
  /** Adds new fixtures of the selected type, at the chosen spot or at the first free one. */
  add: () => void;
  /** Where they would go now, while the actions work on the type. */
  planned: () => Planned | undefined;
  /** The patch that comes in from a table. */
  importing: Importing;
}

/** The fixtures of the rig with their bodies, and what each one shows. Until the engine told the light of now, no fixture has light. */
export interface Light {
  bodies: Accessor<readonly Body[]>;
  lights: Accessor<ReadonlyMap<number, FixtureLight>>;
}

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

/** How many parts of the window use something now. A part that calls `use` counts until it goes. */
function createUses() {
  const [count, setCount] = createSignal(0);
  const use = () => {
    setCount((before) => before + 1);
    onCleanup(() => setCount((before) => before - 1));
  };
  return { count, use };
}

const NO_LIGHT: ReadonlyMap<number, FixtureLight> = new Map();
/** The light of the output for all widgets, and the frame of the engine that the window shows, with its light. */
function createOutputLight(engine: Engine) {
  const { count, use } = createUses();
  const { lights, bodies, cells } = createLights(engine, () => count() > 0);
  const now = createMemo(() => (cells().some((frame) => frame !== undefined) ? lights() : NO_LIGHT));
  const drawnFrame = createMemo<number | undefined>((was) => {
    const picture = engine.picture()?.state.frame;
    return picture === undefined ? was : (shownFrame(picture, cells()) ?? was);
  });
  return { drawnFrame, light: (): Light => { use(); return { bodies, lights: now }; } };
}

/** The fabric for 1 show. */
export function createFabric(engine: Engine, tables: Tables) {
  const { live, act: sendAct } = createLive(engine);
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
      keep(kind, kept(untrack(() => selectionOf(kind)), (id) => there.has(id)));
    });
  }
  const selected: Fabric["selected"] = (kind) => selectionOf(kind).ids.map((id) => ({ kind, id }));
  const select = (kind: Holdable, next: Selection) => batch(() => {
    keep(kind, next);
    setSubject(kind);
    if (next.ids.length > 0) hand.choose(ADDRESS, undefined);
    holdAgain();
  });

  const failed = (error: unknown) => {
    console.error(error);
    hand.end();
    edit.end();
    files.setOpen(false);
    say(() => "This action stopped. The output works.");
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
    const groups = new Set(untrack(() => all("Group").map(({ id }) => id)));
    const answer = await send(engine, edits, (group) => get(group)?.name ?? "");
    const { why, made = [] } = answer;
    if (why !== undefined) say(() => why);
    if (made.length > 0) batch(() => {
      select("Fixture", { ids: made.map(({ id }) => id) });
      adding.added();
    });
    const put = edits.some((edit) => "Put" in edit) ? untrack(() => all("Group").filter(({ id }) => !groups.has(id))) : [];
    return { ...answer, made: [...made, ...put.map(({ id }) => ({ kind: "Group" as const, id }))] };
  };
  /** The change that waits for a second press, and the one that the press before asked for. */
  const [asked, setAsked] = createSignal<Change>();
  let answered: Change | undefined;
  const apply = guarded((what: Change) => {
    const refs = selected("Fixture");
    const question = answered === what ? undefined : what.asks?.(refs, { all, get });
    if (question !== undefined) {
      setAsked(() => what);
      return say(() => question);
    }
    const edits = what.edits(refs, { all, get });
    if (edits.length === 0) return say(() => what.none);
    // The store changes its things in their place, so `did` gets copies.
    const before = refs.flatMap((ref) => { const thing = get(ref); return thing ? [structuredClone(unwrap(thing))] : []; });
    change(edits).then(({ why }) => { if (why === undefined && what.did) say(() => what.did!(before, { all, get })); }).catch(failed);
  });
  /** The operator presses something: what the window said about the press before goes. */
  const next = () => {
    answered = asked();
    setAsked(undefined);
    say(() => undefined);
    files.next();
    hand.next();
  };
  const file = createShowFile(engine);
  const files = createFiles({ file, failed });
  createEffect(on(file.oldFile, (name) => name !== undefined && say(() => oldFileWords(name)), { defer: true }));
  const ask: Ask = { get, freePlace: (from, channels, isAfter) => freePlace(engine, from, channels, isAfter) };
  const hand = createHand({ ask, change, say: (text) => say(() => text), next, guarded, failed });
  createEffect(on(engine.ready, (ready) => ready || hand.end()));
  const adding = createAdding({ hand, ask, isUsed: () => subject() === "Type", patch: things.Fixture, failed });

  const itemsOf = ({ on: of, does }: ActionRow): Items | undefined => {
    if (of === "Type") return adding.items();
    const refs = selected(of);
    if (refs.length === 0) return undefined;
    return does === "copy" ? { copies: refs, quantity: Number(adding.quantity()) } : { refs };
  };
  /** He selects something else while he holds: he holds this now. */
  const holdAgain = () => {
    const row = waits();
    const items = hand.isHeld() && row?.on === subject() ? itemsOf(row) : undefined;
    if (items) hand.wait(items);
  };
  const types = createTypes(engine);
  const pick: Fabric["pick"] = (what, mode) => batch(() => {
    adding.pick(what, mode);
    setSubject("Type");
    holdAgain();
  });
  const reach: Fabric["reach"] = ({ kind, id }) => select(kind, selectionOf(kind).ids.includes(id) ? selectionOf(kind) : { ids: [id], from: id });
  const choose: Fabric["choose"] = (place, spot) => {
    if (subject() === place.takes) select(place.takes, NOTHING);
    hand.choose(place, spot);
  };
  const hold: Fabric["hold"] = guarded((ref, event, { row, grabbed }) => {
    if (event.button !== 0) return;
    const was = selectionOf(ref.kind);
    const how = event.shiftKey ? "row" : event.metaKey ? "more" : "only";
    const press = () => select(ref.kind, pressed(was, ref.id, how, row.map(({ id }) => id)));
    // A press on 1 of some selected things can be the start of a drag of all of them, so it selects this one only when the mouse comes up.
    const waits = how === "only" && was.ids.includes(ref.id);
    if (waits) select(ref.kind, was);
    else press();
    if (grabbed === undefined) return waits && press();
    if (selectionOf(ref.kind).ids.includes(ref.id)) hand.down(event, { refs: selected(ref.kind) }, () => waits && press(), grabbed);
  });
  const holdNew: Fabric["holdNew"] = guarded((what, event, mode) => {
    if (event.button !== 0) return;
    pick(what, mode);
    const items = adding.items();
    if (items) hand.down(event, items, () => {});
    else say(adding.off);
  });
  const add: Fabric["add"] = guarded(() => (adding.off() === undefined ? adding.add() : say(adding.off)));

  const layouts = createLayouts(engine, { tables, screens: () => all("Screen"), say: (text) => say(() => text) });
  const edit = createEdit({ tables, layouts, say: (text) => say(() => text), guarded, failed });
  // What he holds belongs to the layout where he took it, and Edit layout to the one that he edits.
  createEffect(on(createMemo(() => layouts.now().key), () => { hand.end(); edit.leave(); }, { defer: true }));
  createEffect(() => { if (edit.editing()) untrack(hand.end); });

  /** The actions of the first widget in the layout that has some. */
  const main = createMemo(() => opened(layouts.now().layout).map(({ widget }) => tables.widgets[widget]).find((row) => row?.line));
  const line = createMemo(() => tables.actions.filter((row) => row.line === main()?.line));
  const actions = createMemo(() => line().flatMap((row) => ("field" in row ? [] : [row])));
  /** The action that waits for a press on a spot. */
  const waits = createMemo(() => {
    const items = hand.waits();
    const does = items && ("copies" in items ? "copy" : "hold");
    return items && actions().find((row) => row.does === does && (row.on === "Type") === "new" in items);
  });
  /** Why an action does nothing now. The type can be selected beside fixtures, but the line names only 1 of them: then the actions for fixtures wait for a press on one. */
  const offOf = (row: ActionRow) => {
    const { on: of, does } = row;
    if (of === "Type" && does !== "change type") return adding.off();
    const picked = adding.picked();
    if (of === "Type" && !picked) return adding.off();
    const [kind, least] = of === "Type" ? (["Fixture", 1] as const) : [of, row.least ?? 1];
    const count = selected(kind).length;
    if (count === 0) return `Select a ${WORD_OF[kind]}`;
    if (of === "Type") return picked === "panel" ? "Add a pixel panel as a new fixture" : undefined;
    if (subject() !== of) return `Select ${WORD_OF[of]}s in the ${ADDRESS.name} first`;
    if (count < least) return `Select ${least} or more ${WORD_OF[of]}s`;
    if (does === "copy") return adding.offQuantity();
    if (typeof does === "object" && "goal" in does && !keys.widgetWith(does.goal)) return "Add the widget Fixture details to this layout";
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
    change([{ Do: { ChangeType: { fixtures: others, type, mode: name } } }]).then(({ why }) => { if (why === undefined) setSubject("Fixture"); }).catch(failed);
  };
  const run = guarded((row: ActionRow) => {
    if (offOf(row) !== undefined) return say(() => offOf(row) && `${row.name}: ${offOf(row)}`);
    if (row.does === "add") return add();
    if (row.does === "change type") return changeType();
    if (typeof row.does === "object") return "goal" in row.does ? void keys.toGoal(row.does.goal) : apply(row.does);
    const items = itemsOf(row);
    if (waits() === row || !items) hand.end();
    else hand.wait(items);
  });

  const offered = new Set<List>();
  const offer = (list: List) => {
    offered.add(list);
    onCleanup(() => offered.delete(list));
  };
  const selectAll = () => {
    const list = [...offered].find(({ element }) => keys.frame.isUsed(element())) ?? [...offered][0];
    if (list) select(list.kind, { ids: list.row().map(({ id }) => id) });
  };
  const keys = createKeys({ files, tables, layouts, edit, hand, actions, subject, offOf, run, act, selectAll, selectNone: () => select("Fixture", NOTHING), next, guarded });

  const importing = createImporting({ types, change, say: (text) => say(() => text), failed });

  const names: Fabric = { all, get, live: () => live, light, act, change, apply, say: (text) => { if (text !== undefined) say(() => text); }, selected, select: (kind, ids) => select(kind, { ids }), offer, modes: createModes(engine), subject, reach, hold, holdNew, target: hand.target, choose, chosen: hand.chosenIn, types, picked: adding.picked, pick, recent: adding.recent, newPanel: { panel: adding.panel, size: adding.size, fault: adding.fault, setSize: adding.setSize, change: adding.changePanel }, quantity: adding.quantity, group: adding.group, setGroup: adding.setGroup, add, planned: adding.planned, importing };
  return { ...names, ...keys, tables, layouts, edit, failed, main, line, actions, subject, offOf, run, waits, asked, file, files, hand, setQuantity: adding.setQuantity, said, places, showsSaid, drawnFrame };
}

/** What the parts of the fabric know. A widget sees only `Fabric`. */
export type Inside = ReturnType<typeof createFabric>;

export const FabricContext = createContext<Inside>();
export const useInside = (): Inside => useContext(FabricContext)!;
export const useFabric = (): Fabric => useInside();
