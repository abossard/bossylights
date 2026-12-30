// The fabric of the new window: what a widget can ask, change and do. A widget knows this, the kit and the types, and no other widget.
import { batch, createComputed, createContext, createEffect, createMemo, createSignal, on, onCleanup, untrack, useContext, type Accessor } from "solid-js";
import { createStore, reconcile, type SetStoreFunction } from "solid-js/store";
import type { Engine } from "../engine";
import { ADDRESS } from "./address";
import { createAdding, type Picked } from "./adding";
import { createEdit } from "./edit";
import { opened } from "./grid";
import { createHand, type Ask, type Ghost, type Place, type Target } from "./hand";
import { createKeys } from "./keys";
import { createLayouts } from "./layouts";
import { kept, NOTHING, pressed, type Selection } from "./selection";
import type { ActionRow, Subject, Tables } from "./tables";
import { WORD_OF, type Act, type Answer, type Edit, type FixtureType, type Holdable, type Items, type Kind, type Live, type Mode, type Ref, type Things, type TypeName } from "./things";
import { change as send, createLive, createModes, createSearch, createThings, freePlace } from "./today";

export interface Fabric {
  /** The things of a kind, in the order of the show. Each one stays the same object while it changes. */
  all: <K extends Kind>(kind: K) => readonly Things[K][];
  get: <K extends Kind>(ref: Ref<K>) => Things[K] | undefined;
  live: () => Live;
  /** Does it now. When it does nothing or the engine refuses it, the window says why. `level`: in percent. */
  act: (act: Act, level?: number) => void;
  /** Changes the show: the edits are 1 step of Undo. New fixtures are selected. When the engine refuses them, the window and the answer say why. */
  change: (edits: readonly Edit[]) => Promise<Answer>;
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
  /** The mouse goes down on a type of the library: it is selected, and a drag holds new fixtures of it. */
  holdNew: (type: FixtureType, event: PointerEvent) => void;
  /** A widget where things can go. It gives what the widget shows of the held things. */
  target: <Spot extends string | number>(target: Target<Spot>) => Accessor<Ghost<Spot> | undefined>;
  /** He presses a spot with nothing in his hand, or beside each spot: no thing is selected, and the next new things go to this spot. */
  choose: <Spot extends string | number>(place: Place<Spot>, spot: Spot | undefined) => void;
  chosen: <Spot extends string | number>(place: Place<Spot>) => Spot | undefined;

  /** The types of the library for a text. */
  search: (text: string) => Promise<readonly FixtureType[]>;
  /** The modes of a type, as soon as the engine told them. A type that is not in the library has none. */
  modes: (type: TypeName) => readonly Mode[] | undefined;
  /** What the actions work on: the selected things of a kind, or the selected type. */
  subject: () => Subject;
  /** The selected type of the library, with its mode. */
  picked: () => Picked | undefined;
  pick: (type: FixtureType, mode?: number) => void;
  /** Adds new fixtures of the selected type, at the chosen spot or at the first free one. */
  add: () => void;
  /** Where they would go now, while the actions work on the type. */
  planned: () => Ghost<number> | undefined;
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

/** The fabric for 1 show. */
export function createFabric(engine: Engine, tables: Tables) {
  const { live, act: sendAct } = createLive(engine);
  const things = createThings(engine);
  const lists: { [K in Kind]: Accessor<readonly Things[K][]> } = { Fixture: createList(things.Fixture), Group: createList(things.Group), Output: createList(things.Output), Screen: createList(things.Screen) };
  const all: Fabric["all"] = (kind) => lists[kind]();
  const get: Fabric["get"] = ({ kind, id }) => all(kind).find((thing) => thing.id === id);

  // What the window says goes with the next press, and when it is no longer true.
  const [words, setWords] = createSignal<() => string | undefined>(() => undefined);
  const said = createMemo(() => words()());
  const say = (text: () => string | undefined) => setWords(() => text);
  /** The places in the dock that show what the window says. With none, the line at the top shows it. */
  const [places, setPlaces] = createSignal(0);
  const showsSaid = () => {
    setPlaces((count) => count + 1);
    onCleanup(() => setPlaces((count) => count - 1));
  };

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
    const makes = edits.flatMap((edit) => ("Put" in edit ? [edit.Put.kind] : "Do" in edit && "Patch" in edit.Do ? ["Fixture" as const] : []));
    const before = new Map(untrack(() => makes.map((kind) => [kind, new Set(all(kind).map(({ id }) => id))])));
    const why = await send(engine, edits, (group) => get(group)?.name ?? "");
    if (why !== undefined) {
      say(() => why);
      return { why };
    }
    const made = untrack(() => [...before].flatMap(([kind, ids]) => all(kind).flatMap(({ id }) => (ids.has(id) ? [] : [{ kind, id }]))));
    const news = made.flatMap(({ kind, id }) => (kind === "Fixture" ? [id] : []));
    if (news.length > 0) batch(() => {
      select("Fixture", { ids: news });
      adding.setQuantity("1");
    });
    return { made };
  };
  /** The operator presses something: what the window said about the press before goes. */
  const next = () => {
    say(() => undefined);
    hand.next();
  };
  const ask: Ask = { get, freePlace: (from, channels) => freePlace(engine, from, channels) };
  const hand = createHand({ ask, change, say: (text) => say(() => text), next, guarded, failed });
  createEffect(on(engine.ready, (ready) => ready || hand.end()));
  const adding = createAdding({ hand, ask, isUsed: () => subject() === "Type", patch: things.Fixture, failed });

  const itemsOf = (of: Subject): Items | undefined => {
    if (of === "Type") return adding.items();
    const refs = selected(of);
    return refs.length > 0 ? { refs } : undefined;
  };
  /** What the things are that he holds until he presses a spot. */
  const waits = createMemo((): Subject | undefined => { const items = hand.waits(); return items && ("new" in items ? "Type" : items.refs[0]?.kind); });
  /** He selects something else while he holds: he holds this now. */
  const holdAgain = () => {
    if (!hand.isHeld() || waits() !== subject()) return;
    const items = itemsOf(subject());
    if (items) hand.wait(items);
  };
  const find = createSearch(engine);
  /** It reads whether the engine answers, so the library asks again after a new start of the engine. */
  const search: Fabric["search"] = (text) => (engine.ready() ? find(text) : Promise.resolve([]));
  const pick: Fabric["pick"] = (type, mode) => batch(() => {
    adding.pick(type, mode);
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
  const holdNew: Fabric["holdNew"] = guarded((type, event) => {
    if (event.button !== 0) return;
    pick(type);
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
  /** Why an action does nothing now. The type can be selected beside fixtures, but the line names only 1 of them: then the actions for fixtures wait for a press on one. */
  const offOf = ({ on: of, does }: ActionRow) => {
    if (of === "Type") return adding.off();
    if (subject() !== of || selected(of).length === 0) return `Select a ${WORD_OF[of]}`;
    if (typeof does === "object" && "goal" in does && !keys.widgetWith(does.goal)) return "Add the widget Fixture details to this layout";
    return undefined;
  };
  const run = guarded((row: ActionRow) => {
    if (offOf(row) !== undefined) return say(() => offOf(row) && `${row.name}: ${offOf(row)}`);
    if (row.does === "add") return add();
    if (row.on !== "Type" && row.does !== "hold") {
      if ("goal" in row.does) return void keys.toGoal(row.does.goal);
      return void change(row.does.edits(selected(row.on))).catch(failed);
    }
    const items = itemsOf(row.on);
    if (waits() === row.on || !items) hand.end();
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
  const keys = createKeys({ tables, layouts, edit, hand, actions, subject, offOf, run, act, selectAll, selectNone: () => select("Fixture", NOTHING), next, guarded });

  const names: Fabric = { all, get, live: () => live, act, change, say: (text) => { if (text !== undefined) say(() => text); }, selected, select: (kind, ids) => select(kind, { ids }), offer, modes: createModes(engine), subject, reach, hold, holdNew, target: hand.target, choose, chosen: hand.chosenIn, search, picked: adding.picked, pick, add, planned: adding.planned };
  return { ...names, ...keys, tables, layouts, edit, failed, main, line, actions, subject, offOf, run, waits, hand, quantity: adding.quantity, setQuantity: adding.setQuantity, said, places, showsSaid };
}

/** What the parts of the fabric know. A widget sees only `Fabric`. */
export type Inside = ReturnType<typeof createFabric>;

export const FabricContext = createContext<Inside>();
export const useInside = (): Inside => useContext(FabricContext)!;
export const useFabric = (): Fabric => useInside();
