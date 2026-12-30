// The fabric of the new window: what a widget can ask, change and do. A widget knows this, the kit and the types, and no other widget.
import { createComputed, createContext, createEffect, createMemo, createSignal, on, onCleanup, untrack, useContext, type Accessor, type JSX } from "solid-js";
import { createStore, reconcile, type SetStoreFunction } from "solid-js/store";
import type { Engine } from "../engine";
import { read, settled, type Layout } from "./grid";
import { createHand, type Ghost, type Target } from "./hand";
import { ACT_OF, createKeys } from "./keys";
import { kept, NOTHING, pressed, type Selection } from "./selection";
import { WORD_OF, type Act, type Answer, type Edit, type Holdable, type Kind, type Live, type Ref, type Things } from "./things";
import { change as send, createLive, createThings } from "./today";

/** What joins a widget with its actions. */
export type Line = "patch";

/** A row of the table of widgets. */
export interface WidgetRow {
  name: string;
  view: () => JSX.Element;
  /** The smallest size that it needs: in the cells of a grid of 12 x 8, and in the dock in cells of 48 x 2. */
  least: readonly [columns: number, rows: number];
  /** Its actions are on the line of actions. */
  line?: Line;
  /** The operator cannot remove it from the dock. */
  stays?: true;
}

/** A row of the table of actions. Its place on the line is its place in the table. */
export interface ActionRow {
  line: Line;
  name: string;
  /** As the desk shows it, for example "M" or "⌫". */
  key: string;
  /** It works on the selected things of this kind, so it is off while none is selected. */
  on: Holdable;
  /** What it does: it changes the show, or the operator holds the things until he presses a place. */
  does: { edits: (refs: readonly Ref[]) => Edit[] } | "hold";
  /** It takes much away: it is alone at the right end, with a red edge. */
  last?: true;
}

export interface Tables {
  widgets: Record<string, WidgetRow>;
  actions: readonly ActionRow[];
  /** The first one shows at the start. */
  layouts: readonly [Layout, ...Layout[]];
  dock: Layout;
}

export interface Fabric {
  /** The things of a kind, in the order of the show. Each one stays the same object while it changes. */
  all: <K extends Kind>(kind: K) => readonly Things[K][];
  get: <K extends Kind>(ref: Ref<K>) => Things[K] | undefined;
  live: () => Live;
  /** Does it now. When it does nothing or the engine refuses it, the window says why. `level`: in percent. */
  act: (act: Act, level?: number) => void;
  selected: (kind: Holdable) => readonly Ref<Holdable>[];
  select: (kind: Holdable, refs: readonly Ref<Holdable>[]) => void;
  /**
   * The mouse goes down on a thing: it is selected, and a drag holds each selected thing. Shift selects the row from the last press, and Command 1 more.
   * `row` has the things as the widget shows them, one after the other. `grabbed` is where in its things the operator took it.
   */
  hold: (ref: Ref<Holdable>, event: PointerEvent, how: { row: readonly Ref[]; grabbed: number }) => void;
  /** A widget where things can go. It gives what the widget shows of the held things. */
  target: <Spot extends string | number>(target: Target<Spot>) => Accessor<Ghost<Spot> | undefined>;
  /** Changes the show: the edits are 1 step of Undo. The window says why the engine refused them. */
  change: (edits: readonly Edit[]) => Promise<Answer>;
}

const LEAST = [1, 1] as const;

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
  const lists: { [K in Kind]: Accessor<readonly Things[K][]> } = { Fixture: createList(things.Fixture), Output: createList(things.Output), Screen: createList(things.Screen) };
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

  // The ids of the selected things. A thing that goes is no longer selected, also when Undo brings it back.
  const [selections, setSelections] = createSignal<Partial<Record<Holdable, Selection>>>({});
  const selectionOf = (kind: Holdable) => selections()[kind] ?? NOTHING;
  const setSelection = (kind: Holdable, next: Selection) => setSelections((before) => ({ ...before, [kind]: next }));
  for (const kind of Object.keys(WORD_OF) as Holdable[]) {
    createComputed(() => {
      const there = new Set(all(kind).map(({ id }) => id));
      setSelection(kind, kept(untrack(() => selectionOf(kind)), (id) => there.has(id)));
    });
  }
  const selected: Fabric["selected"] = (kind) => selectionOf(kind).ids.map((id) => ({ kind, id }));
  const select: Fabric["select"] = (kind, refs) => setSelection(kind, { ids: refs.map(({ id }) => id) });

  const failed = (error: unknown) => {
    console.error(error);
    hand.end();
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
    const answer = await send(engine, edits);
    if (answer.why !== undefined) say(() => answer.why);
    return answer;
  };
  /** The operator presses something: what the window said about the press before goes. */
  const next = () => {
    say(() => undefined);
    hand.next();
  };
  const hand = createHand({ change, say: (text) => say(() => text), get, next, guarded, failed });
  createEffect(on(engine.ready, (ready) => ready || hand.end()));
  const hold: Fabric["hold"] = guarded((ref, event, { row, grabbed }) => {
    if (event.button !== 0) return;
    const was = selectionOf(ref.kind);
    const how = event.shiftKey ? "row" : event.metaKey ? "more" : "only";
    const press = () => setSelection(ref.kind, pressed(was, ref.id, how, row.map(({ id }) => id)));
    // A press on 1 of some selected things can be the start of a drag of all of them, so it selects this one only when the mouse comes up.
    const waits = how === "only" && was.ids.includes(ref.id);
    if (!waits) press();
    if (selectionOf(ref.kind).ids.includes(ref.id)) hand.down(event, selected(ref.kind), grabbed, () => waits && press());
  });

  const stays = tables.dock.widgets.filter(({ widget }) => tables.widgets[widget]?.stays);
  /** The layout `own` of the desk, or the one that a client stored in its place. */
  const shown = (own: Layout) =>
    createMemo(() => {
      const stored = all("Screen").map(({ data }) => read(data)).find((layout) => layout !== undefined && layout.of === own.of);
      return stored ? settled(stored, own === tables.dock ? stays : [], (widget) => tables.widgets[widget]?.least ?? LEAST) : own;
    });
  const dock = shown(tables.dock);
  const layout = shown(tables.layouts[0]);
  /** The actions of the first widget in the layout that has some. */
  const main = createMemo(() => layout().widgets.map(({ widget }) => tables.widgets[widget]).find((row) => row?.line));
  const actions = createMemo(() => tables.actions.filter(({ line }) => line === main()?.line));
  /** Why an action does nothing now. */
  const offOf = ({ on: kind }: ActionRow) => (selected(kind).length === 0 ? `Select a ${WORD_OF[kind]}` : undefined);
  const run = guarded((row: ActionRow) => {
    if (offOf(row) !== undefined) return say(() => offOf(row) && `${row.name}: ${offOf(row)}`);
    const refs = selected(row.on);
    if (row.does !== "hold") void change(row.does.edits(refs)).catch(failed);
    else if (hand.waits()) hand.end();
    else hand.wait(refs);
  });

  createKeys({
    next,
    guarded,
    press: (key) => {
      const what = ACT_OF.get(key);
      const row = actions().find((each) => each.key === key);
      if (key === "Esc") hand.end();
      else if (what) act(what);
      else if (row) run(row);
      else return false;
      return true;
    },
  });

  const names: Fabric = { all, get, live: () => live, act, selected, select, hold, target: hand.target, change };
  return { ...names, tables, layout, dock, main, actions, offOf, run, waits: hand.waits, said, places, showsSaid };
}

/** What the parts of the fabric know. A widget sees only `Fabric`. */
export type Inside = ReturnType<typeof createFabric>;

export const FabricContext = createContext<Inside>();
export const useInside = (): Inside => useContext(FabricContext)!;
export const useFabric = (): Fabric => useInside();
