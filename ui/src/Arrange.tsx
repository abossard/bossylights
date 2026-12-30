import { createMemo, createSignal, createUniqueId, For, onCleanup, Show, type Accessor } from "solid-js";
import type { Engine } from "./engine";
import type { Command, Reply, StoredLayout, View } from "./engine-api";
import { type Axis, type Cell, deskLayout, DRAWS, type Draws, drawsOf, drawView, freeCells, hideView, isDesk, layoutsOf, moveView, putView, regionOf, showView, sizeGrid, sizeView, VIEWS } from "./layouts";
import { DoctorButton, type DoctorView } from "./Doctor";
import type { Learn } from "./Learn";
import { commandFeedback, type Feedback } from "./PlaybackControls";
import { AT, commandError, WORDS } from "./refusals";
import { Button, Confirm, Field, List, ListRow, Note, offWith, Row, saidOnce, Stack, View as Frame } from "./kit/index";

const { Locked: LAYOUT_LOCKED } = AT.layout;

/** Lock (A 36): while it is on, the desk refuses Arrange, each change of the layout and a change of the buttons and pages in Execute. The engine keeps it. `feedback` has the refusal of the engine: the caller shows it. */
function LockButton(props: { engine: Engine; feedback: Feedback }) {
  const locked = () => props.engine.picture()?.locked ?? false;
  return (
    <Button kind="toggle" label="Lock" state={locked() ? "on" : "off"} onPress={() => {
      props.feedback.clear();
      void props.feedback.send({ LockExecute: { on: !locked() } });
    }} />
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
}) {
  const [reason, setReason] = createSignal("");
  /** The name of the layout that the last press on Store layout stored in its place, or nothing (A 111). */
  const [stored, setStored] = createSignal("");
  /** The names of the layout buttons. */
  const names = createMemo(() => layoutsOf(props.engine.picture()?.layouts ?? []).map((each) => each.name));
  const send = async (command: Command, then?: (reply: Reply | undefined) => void) => {
    setReason("");
    setStored("");
    const reply = await props.engine.command(command);
    const refusal = commandError(reply, "layout");
    if (refusal) setReason(refusal);
    else then?.(reply);
  };
  const ofShown = (use: (layout: StoredLayout) => void) => {
    const layout = props.shown();
    if (layout) use(layout);
  };
  return {
    reason,
    stored,
    names,
    /** The refusal and the confirmation are gone. */
    clear: () => {
      setReason("");
      setStored("");
    },
    /** The confirmation is gone: the layout that shows has a change after Store layout. */
    forget: () => setStored(""),
    /** The layout that shows has its place in the show file. */
    store: () => ofShown((layout) => void send({ StoreLayout: layout }, () => setStored(layout.name))),
    /** A new layout from the layout that shows, and it shows. */
    add: () =>
      ofShown((layout) => void send({ AddLayout: layout }, (reply) => {
        if (typeof reply === "object" && "Layout" in reply) props.show(reply.Layout.layout.name, reply.Layout.layout);
      })),
    /** The stored layout that shows has the name `to`. */
    rename: (to: string) =>
      ofShown((layout) => {
        const renamed = { ...layout, name: to };
        void send({ RenameLayout: { from: layout.name, to } }, () => props.show(to, renamed));
      }),
    /** The layout of the desk that shows has its default regions again. */
    reset: () =>
      ofShown((layout) => {
        const regions = deskLayout(layout.name);
        if (regions) void send({ RemoveLayout: { name: layout.name } }, () => props.show(layout.name, regions));
      }),
    /** The show file no longer has the stored layout that shows, and then Show shows. */
    remove: () =>
      ofShown((layout) => {
        void send({ RemoveLayout: { name: layout.name } }, () => props.show("Show"));
      }),
  };
}

export type LayoutStore = ReturnType<typeof createLayoutStore>;

/**
 * Undo (UNDO, A 91, A 92): the engine keeps the last changes of the show and of the layouts, and a press takes the last one back.
 * `keep` is called before a change of the layout that shows: the engine keeps the layout as it shows now. When the last change is one of a layout, `restore` shows this layout again, with its changes that are not stored.
 * `done` is called after each change that Undo takes back.
 * While Lock is on, the engine refuses Undo of a change that Lock protects, and it keeps the change.
 */
export function createUndo(props: { engine: Engine; shown: Accessor<StoredLayout | undefined>; restore: (layout: StoredLayout) => void; done: () => void }) {
  const [reason, setReason] = createSignal("");
  return {
    reason,
    /** A change is there to take back. */
    can: () => (props.engine.picture()?.steps.undo ?? null) !== null,
    /** The refusal is gone. */
    clear: () => setReason(""),
    /** The layout that shows is a change that Undo takes back. */
    keep: () => {
      const layout = props.shown();
      if (layout) void props.engine.command({ KeepLayout: layout });
    },
    press: async () => {
      const reply = await props.engine.command("Undo");
      const refusal = commandError(reply, "layout");
      setReason(refusal ?? "");
      if (typeof reply === "object" && "Layout" in reply) props.restore(reply.Layout.layout);
      if (refusal === undefined) props.done();
    },
  };
}

export type LayoutUndo = ReturnType<typeof createUndo>;

/**
 * Play again (A 213): one button with the names of the cue stacks that played before the engine ended, and one that closes it.
 * The engine takes both away: after a press on one of them, and after a start of a cue stack. The refusal goes with them.
 */
function PlayAgain(props: { engine: Engine; names: string; feedback: Feedback }) {
  const press = (request: () => Promise<Reply | undefined>) => {
    props.feedback.clear();
    void props.feedback.hear(request());
  };
  onCleanup(() => props.feedback.clear());
  return (
    <>
      <Button ellipsis label={`Play again: ${props.names}`} onPress={() => press(props.engine.playAgain)} />
      <Button label="Close Play again" glyph="×" onPress={() => press(props.engine.closePlayAgain)} />
    </>
  );
}

/**
 * The line under the bar (A 82): it holds the tools of the layout, Arrange, Store layout, Undo and Lock, and Learn, and it stays on the screen in each layout.
 * A press on Arrange turns it on or off. While Lock is on, the desk refuses to turn Arrange on, and Arrange stays off. A press that turns Arrange off always works.
 * The refusals of the stored layouts and of Undo show here too, also with Arrange off (A 86, A 91). Undo is off while it has no change to take back, and it says why.
 * Doctor is after the tools, while the engine has it: its button says the 1 thing that is open (DOCTOR).
 * After an end of the engine that was no normal Stop, it holds Play again at its right side. The tools stay in their place when Play again or a sentence comes and goes.
 */
export function ToolLine(props: { engine: Engine; arranging: boolean; arrange: (on: boolean) => void; store: LayoutStore; undo: LayoutUndo; learn: Learn; doctor: DoctorView }) {
  const session = createMemo(() => (props.engine.ready() ? Symbol() : undefined));
  const [reason, setReason] = createSignal("");
  const lock = commandFeedback({ engine: props.engine, session });
  const again = commandFeedback({ engine: props.engine, session });
  /** The names of the cue stacks that Play again starts, or nothing. */
  const played = createMemo(() => {
    const picture = props.engine.ready() ? props.engine.picture() : undefined;
    return (picture?.play_again ?? []).flatMap((stack) => picture?.cues.find((each) => each.stack === stack)?.name ?? []).join(", ");
  });
  const press = () => {
    setReason("");
    if (!props.arranging && (props.engine.picture()?.locked ?? false)) return setReason(LAYOUT_LOCKED);
    props.arrange(!props.arranging);
  };
  /** Why each press in this line did nothing. */
  const refusals = () => saidOnce([props.learn.refusal(), reason(), props.store.reason(), props.undo.reason(), lock.reason(), again.reason()]);
  return (
    <div class="tools" data-testid="tools" role="group" aria-label="Tools of the layout">
      <div class="tools-say">
        <For each={refusals()}>{(why) => <Note colour="danger" role="alert">{why}</Note>}</For>
        <Show when={props.store.stored()}>{(name) => <Note colour="ok" role="status">Stored the layout {name()}.</Note>}</Show>
      </div>
      <Button kind="toggle" label="Arrange" state={props.arranging ? "on" : "off"} onPress={press} />
      <Button label="Store layout" onPress={props.store.store} />
      {/* With no engine Undo has the reason of the desk, as each control. */}
      <Button label="Undo" holds={["Undo", WORDS.NothingToUndo]} {...offWith(props.undo.can() || !props.engine.ready() ? undefined : WORDS.NothingToUndo)} onPress={() => void props.undo.press()} />
      <LockButton engine={props.engine} feedback={lock} />
      <Button kind="toggle" label="Learn" state={props.learn.on() ? "on" : "off"} onPress={() => void props.learn.press()} />
      <DoctorButton doctor={props.doctor} />
      <div class="play-again">
        <Show when={played()}>{(names) => <PlayAgain engine={props.engine} names={names()} feedback={again} />}</Show>
      </div>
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
    /** The selected view draws in 2D or in 3D. */
    draw: (draws: Draws) => ofView((layout, selected) => drawView(layout, selected, draws), (selected) => ({ view: selected })),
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

/** The columns and the rows of `of`, a layout, a view or a page, with one press for each column or row more or fewer. */
export function Steps(props: { of: string; columns: number; rows: number; step: (axis: Axis, by: 1 | -1) => void }) {
  const Of = (own: { axis: Axis; name: string; size: number }) => (
    <ListRow
      name={own.name}
      readings={[String(own.size)]}
      actions={
        <>
          <Button local glyph="−" label={`Fewer ${own.name.toLowerCase()} of ${props.of}`} onPress={() => props.step(own.axis, -1)} />
          <Button local glyph="+" label={`More ${own.name.toLowerCase()} of ${props.of}`} onPress={() => props.step(own.axis, 1)} />
        </>
      }
    />
  );
  return (
    <List label={`Size of ${props.of}`}>
      <Of axis={0} name="Columns" size={props.columns} />
      <Of axis={1} name="Rows" size={props.rows} />
    </List>
  );
}

/**
 * Rename, Reset layout and Remove layout of the layout that shows (A 88). They are the last options, so no option of a view moves the steps of the layout. A layout of the desk keeps its name and stays in the desk, so Rename and Remove layout are off for it. A stored layout has no default regions, so Reset layout is off for it.
 * The field Rename is empty and takes the new name: a long name of a layout does not fit in it. It starts again for each layout, so a text that was not saved does not go to the next layout. The second press on Remove layout removes the layout.
 */
function LayoutNames(props: { name: string; store: LayoutStore }) {
  const reason = createUniqueId();
  const desk = () => isDesk(props.name);
  return (
    <Stack>
      <For each={[props.name]}>
        {() => <Field kind="text" label="Rename" value="" saves="enter" {...offWith(desk() ? { by: reason } : undefined)} onText={props.store.rename} />}
      </For>
      <Show when={desk()}>
        <Note id={reason}>A layout of the desk keeps its name.</Note>
      </Show>
      <Button label="Reset layout" {...offWith(desk() ? undefined : "A stored layout has no default regions.")} onPress={props.store.reset} />
      <Confirm colour="danger" label="Remove layout" again={`Press again to remove ${props.name}`} off={desk() ? "A layout of the desk stays in the desk." : undefined} onAsk={props.store.clear} onPress={props.store.remove} />
    </Stack>
  );
}

/**
 * The Layout options (A 82, A 83): they show in the region at the right edge while Arrange is on.
 * "Columns" and "Rows" of the layout change its columns and its rows by 1 for each press (A 85). They show with no view selected and with a view selected, above the options of the view, so they stay at their place.
 * For the selected view: "Columns" and "Rows" change its size by 1 cell for each press, "Hide view" takes it out of the layout, "2D" and "3D" say how the Visualizer draws in this layout, and the list "View in this region" puts another view in its region.
 * With no view selected and a free cell picked, the list "Views that do not show" shows each view that the layout does not show: a press on one shows it in the free region at the cell.
 * Rename, Reset layout and Remove layout come last (A 88).
 */
export function LayoutOptions(props: { layout: Accessor<StoredLayout | undefined>; arrangement: Arrangement; store: LayoutStore }) {
  const arrangement = props.arrangement;
  const at = (view: View) => regionOf(props.layout(), view);
  return (
    <Frame name="Layout options" refused={arrangement.reason()}>
      <Show when={props.layout()}>
        {(layout) => (
          <Stack title="Layout">
            <Steps of="the layout" columns={layout().columns} rows={layout().rows} step={arrangement.grid} />
          </Stack>
        )}
      </Show>
      <Show
        when={arrangement.view()}
        fallback={
          <Show when={arrangement.cell()} fallback={<Note>Press a view or a free cell.</Note>}>
            <Stack title="Views that do not show">
              <Row>
                <For each={VIEWS.filter((view) => !at(view))} fallback={<Note>Each view shows.</Note>}>
                  {(view) => <Button local label={view} onPress={() => arrangement.place(view)} />}
                </For>
              </Row>
            </Stack>
          </Show>
        }
      >
        {(view) => (
          <>
            <Stack title={view()} label={`Options of ${view()}`}>
              <Steps of={view()} columns={at(view())?.[2] ?? 1} rows={at(view())?.[3] ?? 1} step={arrangement.size} />
              <Button local label="Hide view" onPress={arrangement.hide} />
            </Stack>
            <Show when={view() === "Visualizer"}>
              <Stack title="2D or 3D">
                <Row>
                  <For each={DRAWS}>{(draws) => <Button kind="toggle" label={draws} state={drawsOf(props.layout(), view()) === draws ? "on" : "off"} onPress={() => arrangement.draw(draws)} />}</For>
                </Row>
              </Stack>
            </Show>
            <Stack title="View in this region">
              <Row>
                <For each={VIEWS}>{(other) => <Button local kind="toggle" label={other} state={other === view() ? "on" : "off"} onPress={() => arrangement.put(other)} />}</For>
              </Row>
            </Stack>
          </>
        )}
      </Show>
      <Show when={props.layout()}>{(layout) => <LayoutNames name={layout().name} store={props.store} />}</Show>
    </Frame>
  );
}
