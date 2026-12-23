import { createMemo, createSignal, createUniqueId, For, Show, type Accessor } from "solid-js";
import type { Engine } from "./engine";
import type { Command, Reply, StoredLayout, View } from "./engine-api";
import { type Axis, type Cell, deskLayout, freeCells, hideView, isDesk, layoutsOf, moveView, nextNumber, putView, regionOf, showView, sizeGrid, sizeView, VIEWS } from "./layouts";
import type { Learn } from "./Learn";
import { commandError, commandFeedback, type ConnectedControl, NO_CHANGE } from "./PlaybackControls";
import { Button, Field, offWith } from "./kit/index";
import { ENGINE_GONE } from "./kit/situations";

/** What the desk says while Lock is on and the operator tries to change the layout. */
const LAYOUT_LOCKED = "The layout is locked.";

/** The desk keeps this number of changes while it is open (A 92). */
const MOST_UNDO = 50;

/** Lock (A 36): while it is on, the desk refuses Arrange, each change of the layout and a change of the buttons and pages in Execute. The engine keeps it. */
function LockButton(props: ConnectedControl) {
  const feedback = commandFeedback(props);
  const locked = () => props.engine.picture()?.locked ?? false;
  return (
    <div>
      <Button kind="toggle" label="Lock" state={locked() ? "on" : "off"} {...offWith(props.engine.ready() ? undefined : ENGINE_GONE)} onPress={() => {
        feedback.clear();
        void feedback.send({ LockExecute: { on: !locked() } });
      }} />
      <Show when={feedback.reason()}>{(reason) => <p class="refusal" role="alert">{reason()}</p>}</Show>
    </div>
  );
}

/**
 * The stored layouts (A 86, A 87, A 88): "Store layout" stores the layout that shows in its place, "+" adds a layout from it with the next free number as its name, and Rename, Reset layout and Remove layout are in the Layout options.
 * The engine refuses each of them while Lock is on and gives the other refusals. The refusal stays until the next press on one of them, or until the operator shows a layout.
 * `show` shows the layout `name`, with the layout `draft` until the picture of the engine has it: the layout never goes blank in between.
 */
export function createLayoutStore(props: {
  engine: Engine;
  shown: Accessor<StoredLayout | undefined>;
  show: (name: string, draft?: StoredLayout) => void;
  renamed: (from: string, to: string) => void;
  removed: (name: string) => void;
}) {
  const [reason, setReason] = createSignal("");
  /** The name of the layout that the last press on Store layout stored in its place, or nothing (A 111). */
  const [stored, setStored] = createSignal("");
  /** The first press on Remove layout is made: the next press removes the layout that shows. */
  const [armed, setArmed] = createSignal(false);
  /** The names of the layout buttons. */
  const names = createMemo(() => layoutsOf(props.engine.picture()?.layouts ?? []).map((each) => each.name));
  const send = async (command: Command, then?: () => void) => {
    setReason("");
    setStored("");
    const reply = await props.engine.command(command);
    const refusal = typeof reply === "object" && "Refused" in reply && reply.Refused.reason === "Locked" ? LAYOUT_LOCKED : commandError(reply);
    if (refusal) setReason(refusal);
    else then?.();
  };
  const ofShown = (use: (layout: StoredLayout) => void) => {
    const layout = props.shown();
    if (layout) use(layout);
  };
  return {
    reason,
    stored,
    armed,
    names,
    /** The refusal and the confirmation are gone, and the first press on Remove layout is not made. */
    clear: () => {
      setReason("");
      setStored("");
      setArmed(false);
    },
    /** The confirmation is gone: the layout that shows has a change after Store layout. */
    forget: () => setStored(""),
    /** The layout that shows has its place in the show file. */
    store: () => ofShown((layout) => void send({ StoreLayout: layout }, () => setStored(layout.name))),
    /** A new layout from the layout that shows, and it shows. */
    add: () =>
      ofShown((layout) => {
        const copy = { ...layout, name: nextNumber(names()) };
        void send({ StoreLayout: copy }, () => props.show(copy.name, copy));
      }),
    /** The stored layout that shows has the name `to`. */
    rename: (to: string) =>
      ofShown((layout) => {
        const renamed = { ...layout, name: to };
        void send({ RenameLayout: { from: layout.name, to } }, () => {
          props.renamed(layout.name, to);
          props.show(to, renamed);
        });
      }),
    /** The layout of the desk that shows has its default regions again. */
    reset: () =>
      ofShown((layout) => {
        const regions = deskLayout(layout.name);
        if (regions) void send({ RemoveLayout: { name: layout.name } }, () => props.show(layout.name, regions));
      }),
    /** The first press makes the second press remove the stored layout that shows, and then Show shows. */
    remove: () =>
      ofShown((layout) => {
        setReason("");
        if (!armed()) setArmed(true);
        else
          void send({ RemoveLayout: { name: layout.name } }, () => {
            props.removed(layout.name);
            props.show("Show");
          });
      }),
  };
}

export type LayoutStore = ReturnType<typeof createLayoutStore>;

/** The mark in the changes of Undo for an Update that Confirm stored: the engine keeps what it changed (A 124). */
const UPDATE = "update";

/**
 * Undo (A 91, A 92, A 124): the changes that it takes back, the last one at the end. The desk keeps the last 50 while it is open.
 * A change of the layout is the layout as it showed before the change. `keep` is called before a change of the layout that shows. A press on Undo takes back the last change: `restore` shows that layout, with its changes that are not stored.
 * An Update that Confirm stored is a change too (`updated`): a press on Undo asks the engine to give the cues and the palettes of that Update back as they were.
 * The desk refuses Undo while Lock is on and keeps its changes. A layout that the operator removes takes its changes out, and Rename gives them the new name.
 */
export function createUndo(props: { engine: Engine; shown: Accessor<StoredLayout | undefined>; restore: (layout: StoredLayout) => void }) {
  const [before, setBefore] = createSignal<readonly (StoredLayout | typeof UPDATE)[]>([]);
  const [reason, setReason] = createSignal("");
  const add = (change: StoredLayout | typeof UPDATE) => setBefore((list) => [...list, change].slice(-MOST_UNDO));
  /** The engine gives the cues and the palettes of the last Update back as they were. */
  const giveBack = async () => setReason(commandError(await props.engine.command("UndoUpdate")) ?? "");
  return {
    reason,
    /** A change is there to take back. */
    can: () => before().length > 0,
    /** The refusal is gone. */
    clear: () => setReason(""),
    /** The layout that shows is a change that Undo takes back. */
    keep: () => {
      const layout = props.shown();
      if (layout) add(layout);
    },
    /** The Update that Confirm stored is a change that Undo takes back. */
    updated: () => add(UPDATE),
    renamed: (from: string, to: string) => setBefore((list) => list.map((each) => (each !== UPDATE && each.name === from ? { ...each, name: to } : each))),
    removed: (name: string) => setBefore((list) => list.filter((each) => each === UPDATE || each.name !== name)),
    press: () => {
      setReason("");
      if (props.engine.picture()?.locked ?? false) return setReason(LAYOUT_LOCKED);
      const last = before().at(-1);
      if (!last) return;
      setBefore((list) => list.slice(0, -1));
      if (last === UPDATE) void giveBack();
      else props.restore(last);
    },
  };
}

export type LayoutUndo = ReturnType<typeof createUndo>;

/**
 * Play again (A 213): one button with the names of the cue stacks that played before the engine ended, and one that closes it.
 * The engine takes both away: after a press on one of them, and after a start of a cue stack.
 */
function PlayAgain(props: { engine: Engine; names: string }) {
  const [reason, setReason] = createSignal("");
  const send = async (request: Promise<Reply | undefined>) => setReason(commandError(await request) ?? "");
  return (
    <>
      <Show when={reason()}>{(why) => <p class="refusal" role="alert">{why()}</p>}</Show>
      <div class="play-again">
        <Button label={`Play again: ${props.names}`} onPress={() => void send(props.engine.playAgain())} />
        <Button label="Close Play again" glyph="×" onPress={() => void send(props.engine.closePlayAgain())} />
      </div>
    </>
  );
}

/**
 * The line under the bar (A 82): it holds the tools of the layout, Arrange, Store layout, Undo and Lock, and Learn, and it stays on the screen in each layout.
 * A press on Arrange turns it on or off. While Lock is on, the desk refuses to turn Arrange on, and Arrange stays off. A press that turns Arrange off always works.
 * The refusals of the stored layouts and of Undo show here too, also with Arrange off (A 86, A 91). Undo is off while it has no change to take back, and it says why.
 * After an end of the engine that was no normal Stop, it holds Play again at its right side. The tools stay in their place when Play again comes and goes.
 */
export function ToolLine(props: { engine: Engine; arranging: boolean; arrange: (on: boolean) => void; store: LayoutStore; undo: LayoutUndo; learn: Learn }) {
  const session = createMemo(() => (props.engine.ready() ? Symbol() : undefined));
  const [reason, setReason] = createSignal("");
  /** The names of the cue stacks that Play again starts, or nothing. */
  const played = createMemo(() => {
    const picture = props.engine.ready() ? props.engine.picture() : undefined;
    return (picture?.play_again ?? []).flatMap((look) => picture?.looks.find((each) => each.look === look)?.name ?? []).join(", ");
  });
  const press = () => {
    setReason("");
    if (!props.arranging && (props.engine.picture()?.locked ?? false)) return setReason(LAYOUT_LOCKED);
    props.arrange(!props.arranging);
  };
  return (
    <div class="tools" data-testid="tools" role="group" aria-label="Tools of the layout">
      <Button kind="toggle" label="Arrange" state={props.arranging ? "on" : "off"} {...offWith(props.engine.ready() ? undefined : ENGINE_GONE)} onPress={press} />
      <Button label="Store layout" {...offWith(props.engine.ready() ? undefined : ENGINE_GONE)} onPress={props.store.store} />
      <Button label="Undo" holds={["Undo", NO_CHANGE]} {...offWith(props.undo.can() ? undefined : NO_CHANGE)} onPress={props.undo.press} />
      <LockButton engine={props.engine} session={session} />
      <Button kind="toggle" label="Learn" state={props.learn.on() ? "on" : "off"} {...offWith(props.engine.ready() ? undefined : ENGINE_GONE)} onPress={() => void props.learn.press()} />
      <Show when={props.learn.refusal()}>{(why) => <p class="refusal" role="alert">{why()}</p>}</Show>
      <Show when={reason()}>{(why) => <p class="refusal" role="alert">{why()}</p>}</Show>
      <Show when={props.store.reason()}>{(why) => <p class="refusal" role="alert">{why()}</p>}</Show>
      <Show when={props.store.stored()}>{(name) => <p class="stored" role="status">Stored the layout {name()}.</p>}</Show>
      <Show when={props.undo.reason()}>{(why) => <p class="refusal" role="alert">{why()}</p>}</Show>
      <Show when={played()} fallback={<div class="play-again" />}>
        {(names) => <PlayAgain engine={props.engine} names={names()} />}
      </Show>
    </div>
  );
}

/** What Arrange picked: a view with its cover, or a free cell where the operator wants to show a view that does not show. */
type Picked = { view: View } | { cell: Cell };

/**
 * What Arrange picked, and what the desk said about the last change of the layout (A 82, A 83, A 84). `change` takes the layout after a change that works.
 * A press on a cover selects a view. A press on a free cell moves the selected view there. With no view selected, it picks the cell, and the Layout options list the views that do not show.
 * The desk refuses each change while Lock is on, and each change that its rules refuse. A refusal changes nothing, and the next change that works removes it.
 * After a change that works, no view is selected after Hide view, and the view that shows at the cell, or that takes the region, is selected.
 */
export function createArrangement(props: { engine: Engine; shown: Accessor<StoredLayout | undefined>; change: (layout: StoredLayout) => void }) {
  const [picked, setPicked] = createSignal<Picked>();
  const [reason, setReason] = createSignal("");
  /** The selected view, while the layout that shows has a region for it. */
  const view = () => {
    const now = picked();
    return now && "view" in now && regionOf(props.shown(), now.view) ? now.view : undefined;
  };
  /** The picked free cell, while it is in the columns and the rows of the layout that shows. */
  const cell = () => {
    const now = picked();
    const layout = props.shown();
    return now && "cell" in now && layout && now.cell[0] <= layout.columns && now.cell[1] <= layout.rows ? now.cell : undefined;
  };
  const change = (next: StoredLayout | string, then: Picked | undefined) => {
    if (props.engine.picture()?.locked ?? false) return setReason(LAYOUT_LOCKED);
    if (typeof next === "string") return setReason(next);
    setReason("");
    props.change(next);
    setPicked(then);
  };
  /** A change of the selected view. */
  const ofView = (calculate: (layout: StoredLayout, view: View) => StoredLayout | string, then: (view: View) => Picked | undefined) => {
    const layout = props.shown();
    const selected = view();
    if (layout && selected) change(calculate(layout, selected), then(selected));
  };
  return {
    view,
    cell,
    reason,
    /** A press on the cover of a view. */
    select: (next: View) => setPicked({ view: next }),
    /** Nothing is picked and no refusal shows. */
    clear: () => {
      setPicked(undefined);
      setReason("");
    },
    size: (axis: Axis, by: 1 | -1) => ofView((layout, selected) => sizeView(layout, selected, axis, by), (selected) => ({ view: selected })),
    /** A step of the columns or the rows of the layout that shows. What is picked stays picked. */
    grid: (axis: Axis, by: 1 | -1) => {
      const layout = props.shown();
      if (layout) change(sizeGrid(layout, axis, by), picked());
    },
    hide: () => ofView(hideView, () => undefined),
    /** The view `other` takes the region of the selected view. */
    put: (other: View) => {
      if (other !== view()) ofView((layout, selected) => putView(layout, selected, other), () => ({ view: other }));
    },
    /** A press on a free cell. */
    press: (next: Cell) => {
      if (view()) ofView((layout, selected) => moveView(layout, selected, next), (selected) => ({ view: selected }));
      else setPicked({ cell: next });
    },
    /** The view `other` does not show: it takes the free region at the picked cell. */
    place: (other: View) => {
      const layout = props.shown();
      const at = cell();
      if (layout && at) change(showView(layout, other, at), { view: other });
    },
  };
}

export type Arrangement = ReturnType<typeof createArrangement>;

/** One button for each free cell of the layout that shows, while Arrange is on. The picked cell is pressed. */
export function FreeCells(props: { layout: Accessor<StoredLayout | undefined>; arrangement: Arrangement }) {
  const cells = () => {
    const layout = props.layout();
    return layout ? freeCells(layout) : [];
  };
  return (
    <For each={cells()}>
      {([column, row]) => (
        <button
          type="button"
          class="free-cell"
          aria-label={`Free cell at column ${column}, row ${row}`}
          aria-pressed={props.arrangement.cell()?.[0] === column && props.arrangement.cell()?.[1] === row}
          style={{ "grid-area": `${row} / ${column}` }}
          onClick={() => props.arrangement.press([column, row])}
        />
      )}
    </For>
  );
}

/** The steps of one axis of the selected view or of the layout (`of` is its name): its name, its size, and one press for each column or row more or fewer. */
export function Steps(props: { axis: Axis; of: string; size: number; step: (axis: Axis, by: 1 | -1) => void }) {
  const name = () => (props.axis === 0 ? "columns" : "rows");
  return (
    <div class="layout-steps">
      <span class="k-field-label">{props.axis === 0 ? "Columns" : "Rows"}</span>
      <span class="layout-size">{props.size}</span>
      <Button size="small" glyph="−" label={`Fewer ${name()} of ${props.of}`} onPress={() => props.step(props.axis, -1)} />
      <Button size="small" glyph="+" label={`More ${name()} of ${props.of}`} onPress={() => props.step(props.axis, 1)} />
    </div>
  );
}

/**
 * Rename, Reset layout and Remove layout of the layout that shows (A 88). They are the last options, so the title, the refusal and the steps above them stay on the screen when the operator presses a view option. A layout of the desk keeps its name and stays in the desk, so Rename and Remove layout are off for it. A stored layout has no default regions, so Reset layout is off for it.
 * The field Rename is empty and takes the new name: a long name of a layout does not fit in it. It starts again for each layout, so a text that was not saved does not go to the next layout. The second press on Remove layout removes the layout.
 */
function LayoutNames(props: { name: string; store: LayoutStore }) {
  const reason = createUniqueId();
  const desk = () => isDesk(props.name);
  return (
    <div class="layout-names">
      <For each={[props.name]}>
        {() => <Field kind="text" label="Rename" value="" saves="enter" {...offWith(desk() ? { by: reason } : undefined)} onText={props.store.rename} />}
      </For>
      <Show when={desk()}>
        <p class="k-reason" id={reason}>
          A layout of the desk keeps its name.
        </p>
      </Show>
      <Button label="Reset layout" {...offWith(desk() ? undefined : "A stored layout has no default regions.")} onPress={props.store.reset} />
      <Button colour="danger" label={props.store.armed() ? `Press again to remove ${props.name}` : "Remove layout"} {...offWith(desk() ? "A layout of the desk stays in the desk." : undefined)} onPress={props.store.remove} />
    </div>
  );
}

/**
 * The Layout options (A 82, A 83): they show in the region at the right edge while Arrange is on.
 * "Columns" and "Rows" of the layout change its columns and its rows by 1 for each press (A 85). They show with no view selected and with a view selected, above the options of the view, so the refusal and these steps stay on the screen.
 * For the selected view: "Columns" and "Rows" change its size by 1 cell for each press, "Hide view" takes it out of the layout, and the list "View in this region" puts another view in its region.
 * With no view selected and a free cell picked, the list "Views that do not show" shows each view that the layout does not show: a press on one shows it in the free region at the cell.
 * Rename, Reset layout and Remove layout come last (A 88). The refusal is below the title, so the operator sees it without a scroll.
 */
export function LayoutOptions(props: { layout: Accessor<StoredLayout | undefined>; arrangement: Arrangement; store: LayoutStore }) {
  const arrangement = props.arrangement;
  const at = (view: View) => regionOf(props.layout(), view);
  return (
    <section class="layout-options" aria-label="Layout options">
      <p class="layout-options-title">Layout options</p>
      <Show when={arrangement.reason()}>{(why) => <p class="refusal" role="alert">{why()}</p>}</Show>
      <Show when={props.layout()}>
        {(layout) => (
          <>
            <p class="layout-view">Layout</p>
            <Steps axis={0} of="the layout" size={layout().columns} step={arrangement.grid} />
            <Steps axis={1} of="the layout" size={layout().rows} step={arrangement.grid} />
          </>
        )}
      </Show>
      <Show
        when={arrangement.view()}
        fallback={
          <Show when={arrangement.cell()} fallback={<p class="label">Press a view or a free cell.</p>}>
            <section aria-label="Views that do not show">
              <p class="k-field-label">Views that do not show</p>
              <div class="layout-views">
                <For each={VIEWS.filter((view) => !at(view))} fallback={<p class="label">Each view shows.</p>}>
                  {(view) => <Button size="small" label={view} onPress={() => arrangement.place(view)} />}
                </For>
              </div>
            </section>
          </Show>
        }
      >
        {(view) => (
          <>
            <p class="layout-view">{view()}</p>
            <Steps axis={0} of={view()} size={at(view())?.[2] ?? 1} step={arrangement.size} />
            <Steps axis={1} of={view()} size={at(view())?.[3] ?? 1} step={arrangement.size} />
            <Button label="Hide view" onPress={arrangement.hide} />
            <section aria-label="View in this region">
              <p class="k-field-label">View in this region</p>
              <div class="layout-views">
                <For each={VIEWS}>{(other) => <Button kind="toggle" size="small" label={other} state={other === view() ? "on" : "off"} onPress={() => arrangement.put(other)} />}</For>
              </div>
            </section>
          </>
        )}
      </Show>
      <Show when={props.layout()}>{(layout) => <LayoutNames name={layout().name} store={props.store} />}</Show>
    </section>
  );
}
