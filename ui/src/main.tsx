import { batch, createEffect, createMemo, createSignal, ErrorBoundary, For, Index, on, onCleanup, onMount, Show, untrack, type JSX } from "solid-js";
import { Portal, render } from "solid-js/web";
import { Attribute } from "./Attribute";
import { createArrangement, createLayoutStore, createUndo, FreeCells, LayoutOptions, ToolLine } from "./Arrange";
import { Bar, ShowButtons } from "./Bar";
import { EngineView } from "./EngineView";
import { FrameView } from "./FrameView";
import { changedOf, drawsOf, isStrip, layoutsOf, regionOf, shownOf } from "./layouts";
import { Patch, Pixels, universeFault } from "./Patch";
import { commandError } from "./refusals";
import { edgeOf, Execute, type Mode } from "./Execute";
import { PhaseTable } from "./Phases";
import { createLearn, LearnOptions } from "./Learn";
import { createDoctor, DoctorOptions } from "./Doctor";
import { Why } from "./Why";
import { Running } from "./Running";
import { blackoutOn, PlaybackControls } from "./PlaybackControls";
import { FixtureSelection } from "./FixtureSelection";
import { createLights } from "./lights";
import { Visualizer } from "./Visualizer";
import { createTurn, isOwnWindow, type Turn } from "./visualizer-window";
import { Programmer } from "./Programmer";
import { createProgrammer } from "./selection";
import { ShowFileControls } from "./ShowFileControls";
import { SearchAll } from "./SearchAll";
import { SongList } from "./SongList";
import { Timeline } from "./Timeline";
import { createTransport } from "./transport";
import { createSaving } from "./saving";
import { createStay, type Place, type Stay } from "./stay";
import type { Address } from "./connection";
import { connectEngine, engineAddress, type Engine } from "./engine";
import type { ChannelNumbers, Color, OutputKind, Reply, StoredLayout, View as ViewName } from "./engine-api";
import { Button, Confirm, Cover, DeskContext, Field, List, ListRow, named, Note, Picker, Reading, Row, Stack, Status, View, type Desk } from "./kit/index";
import { ENGINE_GONE, engineGone } from "./kit/situations";
import { adapterName, isIpAddress, keptPage, outputFaults, outputLines, outputLineTexts, outputName, outputUniverses, sentLevels, sentText, showLine, shownFrame, shownPage, showTrouble, unreadOf, type KeptPage } from "./picture";
import "./frame.css";
import "./style.css";
import "./cell.css";
import "./phases.css";
import "./timeline.css";
import "./patch-grid.css";
import "./picture.css";
import "./engine.css";

type Sent = Extract<Reply, { Sent: unknown }>["Sent"];

/** What the debug mode of an output shows: the answer, and the engine frame of the picture that the page showed when it asked. */
type Cell = { sent: Sent; frame: number };

/** The DMX values that one output sent: in words, and one hidden mark for each channel that is not at 0. */
function OutputDebug(props: { output: number; sent: Sent | undefined }) {
  const universes = () => props.sent?.universes ?? [];
  const bytes = () => props.sent?.bytes ?? [];
  return (
    <span data-testid={`debug-${props.output}`}>
      {sentText(universes(), bytes())}
      <For each={sentLevels(universes(), bytes())}>{({ universe, address, value }) => <span data-channel={`${universe}/${address}`} data-value={value} aria-hidden="true" />}</For>
    </span>
  );
}

/**
 * One line for each output. Its debug mode shows the DMX values that the output sent, asked again at each new picture.
 * `shows` gets the frame of each open debug cell, in the order of the lines: undefined while the cell waits for its first answer.
 * After a quit no output sends, so no cell shows.
 * Each line has a place for the DMX values and for the Load, so a press on Debug and a new reading move no control.
 * The first press on Remove output moves no line and no button, so the second press at the same place lands on it. `say` shows the reason of a refusal.
 */
function Outputs(props: { engine: Engine; visible: boolean; shows: (cells: ReadonlyArray<number | undefined>) => void; say: (reason: string) => void }) {
  const [debug, setDebug] = createSignal<ReadonlyMap<number, Cell | undefined>>(new Map());
  const asking = new Set<number>();
  const ask = (output: number) => {
    if (asking.has(output)) return;
    asking.add(output);
    const frame = props.engine.picture()?.state.frame ?? 0;
    void props.engine.sent(output).then((reply) => {
      asking.delete(output);
      if (typeof reply === "object" && "Sent" in reply) setDebug((before) => (before.has(output) ? new Map(before).set(output, { sent: reply.Sent, frame }) : before));
      // A new picture came while the engine answered: ask again, so the cell shows the new picture.
      if (props.engine.picture()?.state.frame !== frame && untrack(debug).has(output)) ask(output);
    });
  };
  createEffect(() => {
    const setUps = props.engine.picture()?.project.outputs ?? [];
    const open = untrack(debug);
    // The next output can get the number of one that went: it opens with no debug mode.
    const there = new Map([...open].filter(([output]) => setUps[output - 1]));
    if (there.size < open.size) setDebug(there);
    there.forEach((_, output) => ask(output));
  });
  const toggle = (output: number) => {
    const next = new Map(debug());
    if (!next.delete(output)) {
      next.set(output, undefined);
      ask(output);
    }
    setDebug(next);
  };
  const remove = async (output: number) => {
    const reply = await props.engine.command({ RemoveOutput: { output } });
    props.say(commandError(reply, "removedOutput", { picture: props.engine.picture() }) ?? "");
  };
  const setUpOf = (output: number) => props.engine.picture()?.project.outputs[output - 1];
  /** `text` of the output `output`, with the universes that it sends. */
  const withUniverses = (output: number, text: string) => [text, ...[setUpOf(output)].flatMap((setUp) => (setUp ? [outputUniverses(setUp)] : []))].join(", ");
  const lines = createMemo(() => {
    const picture = props.engine.picture();
    // The last picture says where each output sends; only a connected engine says how it is now.
    return picture ? outputLines(picture, props.engine.connection() === "connected" ? "now" : "before") : [];
  });
  const load = props.engine.observeOutputs(() => props.visible && lines().length > 0);
  createEffect(() => {
    const open = debug();
    props.shows(lines().flatMap((line) => (open.has(line.output) ? [open.get(line.output)?.frame] : [])));
  });
  // After a fault in the view, the status line waits for no debug cell.
  onCleanup(() => props.shows([]));
  return (
    <List label="Outputs" testid="outputs" empty="No output. Add one with Add output.">
      <Index each={lines()}>
        {(line) => (
          <ListRow
            lead={<Status kind="lamp" label="" colour={line().running ? "ok" : "plain"} fill={line().running ? "solid" : "outline"} />}
            name={withUniverses(line().output, line().text)}
            holds={outputLineTexts(setUpOf(line().output)).map((text) => withUniverses(line().output, text))}
            actions={
              <>
                <Button local kind="toggle" label="Debug" state={debug().has(line().output) ? "on" : "off"} onPress={() => toggle(line().output)} />
                <Confirm colour="danger" label="Remove output" again={`Press again to remove ${outputName(setUpOf(line().output))}`} onAsk={() => props.say("")} onPress={() => void remove(line().output)} />
              </>
            }
            more={
              <>
                <Reading>
                  <span role="group" aria-label="Load">
                    <small aria-hidden="true">Load </small>{load()?.get(line().output) ?? "No new reading"}
                  </span>
                </Reading>
                <Reading>
                  <Show when={debug().has(line().output) && !props.engine.stopped()}>
                    <OutputDebug output={line().output} sent={debug().get(line().output)?.sent} />
                  </Show>
                </Reading>
              </>
            }
          />
        )}
      </Index>
    </List>
  );
}

const IP_EXAMPLE = "for example 192.168.1.50:4048";

/** Why a text is not the IP address of a DDP output. */
const ipAddressFault = (text: string): string | undefined => (isIpAddress(text.trim()) ? undefined : `Type the IP address, ${IP_EXAMPLE}`);

/** Why a text is not a number of universes: a whole number from 1. */
const countFault = (text: string): string | undefined => (/^[1-9]\d?$/.test(text.trim()) ? undefined : "Type a number of universes from 1");

/**
 * Adds a DDP output, or a DMX USB Pro that the engine finds, at the first free output number, which the engine finds (A 2).
 * A DDP output sends its number of universes from its first universe, as RGBW or RGB pixels. A DMX USB Pro sends 1 universe (A 6).
 * When the operator picks a DDP device that the engine finds, its address goes into the IP address field.
 * When the engine no longer finds the picked DMX USB Pro or DDP device, the picker goes back to DDP. The IP address stays.
 * A new state of a device moves no control: the choices are in a line that scrolls to the side and takes its width from the row, Add output comes before the fields, and the fields that only DDP has keep their room.
 * `say` tells why an output was not added.
 */
function AddOutput(props: { engine: Engine; say: (reason: string) => void }) {
  /** The picked kind: 0 is DDP, n is DMX USB Pro adapter n. */
  const [adapter, setAdapter] = createSignal(0);
  const [address, setAddress] = createSignal("");
  const [universe, setUniverse] = createSignal("");
  const [count, setCount] = createSignal("1");
  const [colour, setColour] = createSignal<Color>("Rgbw");
  const found = createMemo(() => props.engine.picture()?.adapters ?? 0);
  // Each frame brings a new list: the options change only when the devices change.
  const devices = createMemo(() => props.engine.picture()?.ddp ?? [], [], { equals: (was, now) => was.join() === now.join() });
  const usbNames = createMemo(() => Array.from({ length: found() }, (_, at) => adapterName(at + 1)));
  const options = createMemo(() => named(["DDP", ...devices().map((device) => `DDP ${device}`), ...usbNames()]));
  const picked = () => usbNames()[adapter() - 1] ?? (devices().includes(address()) ? `DDP ${address()}` : "DDP");
  const pick = (name: string) => {
    setAdapter(usbNames().indexOf(name) + 1);
    const chosen = devices().find((device) => `DDP ${device}` === name);
    if (chosen !== undefined) setAddress(chosen);
  };
  createEffect(() => {
    if (adapter() > found()) setAdapter(0);
  });
  const add = async () => {
    const usb = adapter();
    if (usb === 0 && !address()) return props.say(`Type the IP address, ${IP_EXAMPLE}`);
    if (!universe()) return props.say("Type the first universe");
    if (usb === 0 && !count()) return props.say("Type the number of universes");
    props.say("");
    const kind: OutputKind = usb === 0 ? { Ddp: { address: address().trim(), color: colour() } } : { DmxUsbPro: { adapter: usb } };
    const universes = Array.from({ length: usb === 0 ? Number(count()) : 1 }, (_, at) => Number(universe()) + at);
    const reply = await props.engine.command({ AddOutput: { kind, universes } });
    props.say(commandError(reply, "output", { picture: props.engine.picture() }) ?? "");
  };
  return (
    <Row>
      <Row kind="line">
        <Picker kind="segments" label="Output" options={options()} picked={picked()} onPick={pick} />
        <Show when={adapter() === 0}>
          <Pixels order={["Rgbw", "Rgb"]} colour={colour()} onPick={setColour} />
        </Show>
      </Row>
      <Button label="Add output" onPress={() => void add()} />
      <Field kind="text" label="First universe" value={universe()} placeholder="1" saves="enter or leave" refuse={universeFault} onText={(text) => setUniverse(text.trim())} />
      <Row away={adapter() !== 0}>
        <Field kind="text" label="IP address" value={address()} placeholder="192.168.1.50:4048" saves="enter or leave" refuse={ipAddressFault} onText={(text) => setAddress(text.trim())} />
        <Field kind="text" label="Number of universes" value={count()} placeholder="1" saves="enter or leave" refuse={countFault} onText={(text) => setCount(text.trim())} />
      </Row>
    </Row>
  );
}

/** The view Outputs: the form that adds an output, one line for each output, and the last frame. Why the engine did not add or remove an output shows over the view. */
function OutputsView(props: { engine: Engine; visible: boolean; shows: (cells: ReadonlyArray<number | undefined>) => void }) {
  const [reason, setReason] = createSignal("");
  return (
    <View name="Outputs" refused={reason()}>
      <AddOutput engine={props.engine} say={setReason} />
      <Outputs engine={props.engine} visible={props.visible} shows={props.shows} say={setReason} />
      <Stack tall>
        <FrameView frame={props.engine.picture()?.frame ?? []} outputs={props.engine.picture()?.project.outputs ?? []} connected={props.engine.ready()} stopped={props.engine.stopped()} />
      </Stack>
    </View>
  );
}

/** A view with a fault: the fault stays in its region, and the other views work (A 216). `again` draws the view new. */
function ViewFault(props: { view: ViewName; again: () => void }) {
  return (
    <View name={props.view}>
      <Note colour="danger" role="alert">This view stopped. The other views and the output work.</Note>
      <Row>
        <Button local label="Show view again" onPress={props.again} />
      </Row>
    </View>
  );
}

/**
 * The desk is a frame in the window (A 66): the layout fills the window above the bar and the line under it, and the page does not scroll.
 * The desk draws each layout from its data: its columns, its rows and one region for each view (A 78).
 * Each view stays on the page and is hidden in a layout that has no region for it, so a press on a layout button keeps the state of each view (A 67).
 * One fixed region at the right edge of the desk shows the options of the tool that is on, and the lists and the controls of the tempo of Execute, in each layout. The grid gets narrower while it shows (A 70, A 80, A 243).
 * While Arrange is on, a cover on each view takes the press, a button on each free cell takes the press, and the region at the right edge shows the Layout options (A 82, A 83).
 * The edge of the desk shows the tool that is on, and Blackout over it (A 108).
 * `before` is the place of the operator before a fault: the desk shows it again (A 217). `selected` is the layout that the operator selected before the first picture, and `early` hears each one.
 */
function createDesk(engine: Engine, before: Omit<Place, "show_id"> | undefined, selected: string | undefined, early: (layout: string) => void) {
  /** What the three views of the programmer share. Release in the bar uses the selection and the Fade too. */
  const programmer = createProgrammer(engine);
  /** The channel that the operator selected on the universe grid of the Patch. The Why view shows it in each layout that shows Why (A 105). */
  const channel = createSignal<ChannelNumbers>();
  const layout = createSignal("Show");
  /** The page of Execute that this window keeps. A press gives a number or an id, and this effect gives the id while the engine is there. */
  const page = createSignal<KeptPage>({ number: before?.page ?? 1 });
  const pages = () => engine.picture()?.pages ?? [];
  createEffect(() => page[1](keptPage(page[0](), pages(), engine.ready())));
  /** The number of the page that shows. */
  const pageNow = createMemo(() => shownPage(page[0](), pages()));
  /** The layouts that the operator stored. The list changes only when the show change, not at each frame. */
  const stored = createMemo(() => engine.picture()?.layouts ?? []);
  /** The layout that shows with the sizes that the operator gave its views with Arrange. A press on a layout button shows the layout as the show file holds it again (A 72, A 86). */
  const [edited, setEdited] = createSignal<StoredLayout>();
  /** The layout that shows as the show file holds it: a layout of the desk or a stored layout. */
  const held = () => layoutsOf(stored()).find((each) => each.name === layout[0]());
  /** The layout that shows, with the changes of the operator that are not stored. */
  const shown = () => shownOf(edited(), held());
  /** The light of each fixture at the output, for the 2D preview, the Fixture selection, the Visualizer and the picture of the view Engine. */
  const shows = (view: ViewName) => regionOf(shown(), view) !== undefined;
  /** The desk does not draw the Visualizer while it is in its own window. */
  const visualizerTurn = createMemo((): Turn => (engine.picture()?.visualizer_window ? "waiting" : "drawing"));
  const { lights, bodies, cells: lightCells } = createLights(engine, () => shows("Programmer") || shows("Fixture selection") || (shows("Visualizer") && visualizerTurn() === "drawing") || shows("Engine"));
  /** Each view that the Programmer needs and that the layout does not show. */
  const absent = createMemo(() => (["Attribute", "Fixture selection"] as const).filter((view) => !shows(view)));
  /** Undo (A 91, A 92). It turns Learn off, because the control that Learn waits for can be another one after it. */
  const undo = createUndo({ engine, shown, restore: (before) => show(before.name, before), done: () => learn.on() && tool[1](undefined) });
  const transport = createTransport(engine);
  /** The view that the operator selected with its cover, and the free cell that the operator picked. Each change of the layout that shows comes through it (A 82, A 83). */
  const arrangement = createArrangement({
    engine,
    shown,
    change: (next) => {
      undo.keep();
      setEdited(next);
      store.forget();
    },
  });
  /** Stores the layout that shows, adds a layout, and renames, resets and removes it. */
  const store = createLayoutStore({ engine, shown, show: (name, draft) => show(name, draft) });
  /** Shows the layout `name`. A press on a layout button shows it as the show file holds it, so a change that is not stored goes. `draft` is the layout that shows in place of the layout as the show file holds it: a layout that the engine is about to hold, or a layout that Undo gives back (A 86, A 92). */
  const show = (name: string, draft?: StoredLayout) => {
    // Together, so that a layout that the engine is about to hold is never a layout that is gone.
    batch(() => {
      layout[1](name);
      setEdited(draft);
    });
    arrangement.clear();
    store.clear();
    undo.clear();
  };
  /** The first picture has the stored layouts: the layout from before a fault shows again, when the show has it. The place of the MIDI controller wins after a press on it, because that press can come during the load. A layout that the operator selected before that picture stays. */
  const drawn = createMemo(() => engine.picture() !== undefined);
  createEffect(on(drawn, (has) => {
    if (!has) return;
    const controller = engine.picture()?.controller;
    const pressed = before !== undefined && controller !== undefined && controller.turn > 0 ? controller : undefined;
    if (pressed !== undefined) page[1]({ id: pressed.page });
    const first = selected ?? (pressed ?? before)?.layout;
    if (first !== undefined && layoutsOf(stored()).some((each) => each.name === first)) show(first);
  }));
  /** The show file holds the layout as it shows: no change is left to store, so the layout goes when another window removes or renames it. */
  createEffect(() => held() && !changedOf(edited(), held()) && setEdited(undefined));
  /** Another window removed or renamed the layout that shows. */
  createEffect(() => shown() === undefined && show("Show"));
  /** A press on a layout button. A change that is not stored goes, so Undo keeps it (A 92). */
  const press = (name: string) => {
    if (!drawn()) {
      selected = name;
      early(name);
    }
    if (changedOf(edited(), held())) undo.keep();
    show(name);
  };
  /** The MIDI controller and the desk show the same place: a press on the controller shows its layout and its page here, and the engine hears each place that the desk shows, also after each connection. */
  const turns = createMemo(() => engine.picture()?.controller.turn);
  /** The press on the controller that the layout and the page of the desk have: the engine knows from it when the desk tells a place from before a later press. */
  const [has, setHas] = createSignal<number>();
  createEffect(on(turns, (turn, before) => {
    const to = engine.picture()?.controller;
    if (turn !== undefined && before !== undefined && turn > before && to !== undefined) {
      page[1]({ id: to.page });
      if (to.layout !== layout[0]()) press(to.layout);
    }
    setHas(turn);
  }));
  // The window sends the page that it keeps, also when that page is gone: the engine has the same rule for the page that shows then. So a window that nobody touches sends nothing when a page goes.
  createEffect(() => {
    const [turn, kept] = [has(), page[0]()];
    if (engine.ready() && turn !== undefined && "id" in kept) void engine.showPlace({ layout: layout[0](), page: kept.id, turn });
  });
  /** The tool that is on: Arrange, Learn or a tool of Execute. It stays on while the operator shows another layout, but a selected cell of Phases stays only where Phases shows. Two of them are not on at the same time (A 82). */
  const tool = createSignal<Mode>();
  const arranging = () => tool[0]()?.tool === "arrange";
  const learn = createLearn({ engine, on: () => tool[0]()?.tool === "learn", set: (on) => tool[1](on ? { tool: "learn" } : undefined) });
  /** What Arrange picked and what the layout store said goes when Arrange ends. */
  const endArrange = () => {
    arrangement.clear();
    store.clear();
  };
  const arrange = (on: boolean) => {
    if (!on) endArrange();
    tool[1](on ? { tool: "arrange" } : undefined);
  };
  createEffect(on(tool[0], (mode) => mode && mode.tool !== "arrange" && endArrange(), { defer: true }));
  /** The edge of the desk shows the tool that is on. Blackout is red over each tool, and the tool stays on under it (A 108). */
  const edge = () => (blackoutOn(engine) ? "danger" : edgeOf(tool[0]()));
  /** The frame of the picture that each open debug cell of the Outputs view shows. */
  const [cells, setCells] = createSignal<ReadonlyArray<number | undefined>>([], { equals: (was, now) => was.length === now.length && was.every((cell, at) => cell === now[at]) });
  const frame = createShownFrame(engine, () => [...cells(), ...lightCells()]);
  /** The place in the region at the right edge where Execute opens the options of a cue stack. */
  const [options, setOptions] = createSignal<HTMLElement>();
  /** Whether Execute shows something in the region at the right edge: the options of its tool, the controls of the tempo or a list. */
  const [executeOptions, setExecuteOptions] = createSignal(false);
  const doctor = createDoctor({ engine });
  /** Doctor shows in the region at the right edge while nothing else needs the region. */
  const doctorShows = () => doctor.on() && !arranging() && !learn.on() && !executeOptions();
  /** Execute failed: its tool and its region at the right edge end with it (A 216). */
  const endExecute = () => {
    setExecuteOptions(false);
    if (!arranging() && !learn.on()) tool[1](undefined);
  };
  /** A view in its region. `failed` hears each fault of the view. `simpler` puts the view in a state that has less in it: a view that fails again at Show view again tries that state too. */
  const Pane = (props: { view: ViewName; failed?: () => void; simpler?: () => void; children: JSX.Element }) => {
    let faults = 0;
    const again = (reset: () => void) => {
      const before = faults;
      reset();
      if (faults === before || !props.simpler) return;
      props.simpler();
      reset();
    };
    const region = () => regionOf(shown(), props.view);
    /** The grid area of the region of the view, or nothing when the layout has no region for it. */
    const place = () => {
      const at = region();
      return at && { "grid-area": `${at[1]} / ${at[0]} / span ${at[3]} / span ${at[2]}` };
    };
    return (
      <div class="pane" data-view={props.view} hidden={!place()} style={place()} data-size={isStrip(region()) ? "strip" : undefined}>
        <ErrorBoundary fallback={(error, reset) => {
          console.error(error);
          faults += 1;
          props.failed?.();
          return <ViewFault view={props.view} again={() => again(reset)} />;
        }}>
          {props.children}
        </ErrorBoundary>
        <Show when={arranging() && region()}>
          {(at) => <Cover name={props.view} columns={at()[2]} rows={at()[3]} selected={arrangement.view() === props.view} onPress={() => arrangement.select(props.view)} />}
        </Show>
      </div>
    );
  };
  return {
    edge,
    frame,
    place: () => ({ layout: layout[0](), page: pageNow() }),
    showOutputs: () => press("Outputs"),
    views: (
      <div class="desk">
        <div class="layout" data-testid="layout" style={{ "--columns": shown()?.columns, "--rows": shown()?.rows }}>
          <Pane view="Masters">
            <PlaybackControls engine={engine} />
          </Pane>
          <Pane view="Execute" failed={endExecute} simpler={() => page[1]({ number: 1 })}>
            <Execute engine={engine} mode={tool} page={page} fade={programmer.fade[0]} optionsIn={options} needsOptions={setExecuteOptions} />
          </Pane>
          <Pane view="Running">
            <Running engine={engine} />
          </Pane>
          <Pane view="Outputs">
            <OutputsView engine={engine} visible={shows("Outputs")} shows={setCells} />
          </Pane>
          <Pane view="Show file">
            <ShowFileControls engine={engine} />
          </Pane>
          <Pane view="Patch">
            <Patch engine={engine} channel={channel} />
          </Pane>
          <Pane view="Why">
            <Why engine={engine} channel={channel[0]()} />
          </Pane>
          <Pane view="Song list">
            <SongList engine={engine} transport={transport} shows={() => shows("Song list")} />
          </Pane>
          <Pane view="Phases">
            <PhaseTable engine={engine} mode={tool} shows={() => shows("Phases")} />
          </Pane>
          <Pane view="Timeline">
            <Timeline engine={engine} transport={transport} arranging={arranging()} mode={tool} />
          </Pane>
          <Pane view="Engine">
            <EngineView engine={engine} shows={() => shows("Engine")} lights={lights} />
          </Pane>
          <Pane view="Visualizer">
            <Visualizer engine={engine} shows={() => shows("Visualizer")} draws={() => drawsOf(shown(), "Visualizer")} turn={visualizerTurn} lights={lights} bodies={bodies} />
          </Pane>
          <Pane view="Programmer">
            <Programmer engine={engine} programmer={programmer} lights={lights} absent={absent()} />
          </Pane>
          <Pane view="Attribute">
            <Attribute attribute={programmer.attribute} />
          </Pane>
          <Pane view="Fixture selection">
            <FixtureSelection engine={engine} programmer={programmer} lights={lights} />
          </Pane>
          <Show when={arranging()}>
            <FreeCells layout={shown} arrangement={arrangement} />
          </Show>
        </div>
        <section class="options-edge" aria-label="Tool options" data-testid="options-edge" hidden={!arranging() && !learn.on() && !executeOptions() && !doctorShows()} ref={setOptions} />
        <Show when={arranging() && options()}>
          {(mount) => (
            <Portal mount={mount()}>
              <LayoutOptions layout={shown} arrangement={arrangement} store={store} />
            </Portal>
          )}
        </Show>
        <SearchAll engine={engine} show={() => press("Song")} />
        <Show when={learn.on() && options()}>
          {(mount) => (
            <Portal mount={mount()}>
              <LearnOptions engine={engine} learn={learn} />
            </Portal>
          )}
        </Show>
        <Show when={doctorShows() && options()}>
          {(mount) => (
            <Portal mount={mount()}>
              <DoctorOptions doctor={doctor} show={press} />
            </Portal>
          )}
        </Show>
      </div>
    ),
    buttons: <ShowButtons engine={engine} names={store.names} layout={layout[0]} show={press} changed={changedOf(edited(), held())} add={store.add} programmer={programmer} />,
    tools: <ToolLine engine={engine} arranging={arranging()} arrange={arrange} store={store} undo={undo} learn={learn} doctor={doctor} />,
  };
}

/** The shell starts the engine no more: it gives the page the event `bossylights-engine-gone`, again and again. True from the event until an engine answers. */
function createEngineGone(engine: Engine) {
  const [gone, setGone] = createSignal(false);
  const tell = () => setGone(!engine.ready());
  onMount(() => window.addEventListener("bossylights-engine-gone", tell));
  onCleanup(() => window.removeEventListener("bossylights-engine-gone", tell));
  createEffect(() => engine.ready() && setGone(false));
  return gone;
}

/** No engine answers. It stays true while the page tries to connect again, until an engine answers. It is false during the first try. */
const createLost = (engine: Engine) => createMemo<boolean>((was) => !engine.ready() && (was || (engine.connection() !== "connecting" && engine.connection() !== "connected")), false);

/** The engine frame of the picture that the page shows, with its `cells` final: its debug cells and its light. It stays as it was while one of them waits for its first answer. */
const createShownFrame = (engine: Engine, cells: () => ReadonlyArray<number | undefined>) =>
  createMemo<number | undefined>((was) => {
    const picture = engine.picture()?.state.frame;
    return picture === undefined ? was : (shownFrame(picture, cells()) ?? was);
  });

/** The shell starts the engine no more. */
const NoStart = () => <Note id={ENGINE_GONE.by} colour="danger" role="alert">The engine does not start. Quit Bossylights, then open it again.</Note>;

/** What each part asks the desk. */
const deskOf = (engine: Engine): Desk => ({
  off: () => (engine.ready() ? undefined : ENGINE_GONE),
  unread: (view) => unreadOf(engine.picture(), view as ViewName),
});

function App(props: { address: Address; children: (engine: ReturnType<typeof connectEngine>) => JSX.Element }) {
  const engine = connectEngine(props.address);
  onCleanup(engine.close);
  return <DeskContext.Provider value={deskOf(engine)}>{props.children(engine)}</DeskContext.Provider>;
}

/** The own window of the Visualizer: the view in 3D over the full page, and why no engine answers. The desk alone keeps the place of the operator. */
function VisualizerWindow(props: { engine: ReturnType<typeof connectEngine> }) {
  const { engine } = props;
  const gone = createEngineGone(engine);
  const lost = createLost(engine);
  const turn = createTurn(engine);
  const { lights, bodies, cells } = createLights(engine, () => turn() === "drawing");
  const frame = createShownFrame(engine, cells);
  const name = createMemo(() => engine.picture()?.show_name);
  createEffect(() => { document.title = name() ? `Visualizer - ${name()}` : "Visualizer"; });
  const show = createMemo(() => engine.picture()?.show_id ?? 0);
  const view = createMemo(on(show, (id) => (
    <ErrorBoundary fallback={(error, reset) => {
      console.error(error);
      return <ViewFault view="Visualizer" again={reset} />;
    }}>
      <Visualizer own engine={engine.forShow(id)} shows={() => true} draws={() => "3D"} turn={turn} lights={lights} bodies={bodies} />
    </ErrorBoundary>
  )));
  return (
    <main>
      <div class="pane" data-view="Visualizer">{view()}</div>
      <Show when={gone()} fallback={<Show when={lost()}><Note id={ENGINE_GONE.by} colour="danger" role="alert">{engineGone(engine.stopped())}</Note></Show>}>
        <NoStart />
      </Show>
      <span hidden data-status={engine.connection()} data-frame={frame()} data-testid="status">{engine.connection()}</span>
    </main>
  );
}

/** Keep Blackout and the Grand Master on the same connection. Replace only the show controls. */
function DeskWindow(props: { engine: ReturnType<typeof connectEngine>; address: Address; stay: Stay }) {
  const { engine } = props;
  const gone = createEngineGone(engine);
  const lost = createLost(engine);
  /** What each layout shows: the engine that is not connected, or each output with a fault. The desk does not know the outputs without an engine. */
  const fault = createMemo(() => {
    if (lost()) return engineGone(engine.stopped());
    const picture = engine.picture();
    return picture ? outputFaults(picture) : "";
  });
  const saving = createSaving(() => engine.picture()?.show);
  const line = createMemo(() => {
    const picture = engine.picture();
    return picture ? showLine(picture, !lost(), saving()) : "";
  });
  /** The changes are unsaved, or the desk has no show file. */
  const unsaved = () => {
    const file = engine.picture()?.show;
    return !lost() && file !== undefined && showTrouble(file) !== undefined;
  };
  const name = createMemo(() => engine.picture()?.show_name);
  createEffect(() => { document.title = name() ? `${name()} - Bossylights` : "Bossylights"; });
  const show = createMemo(() => engine.picture()?.show_id ?? 0);
  /** The layout that the operator selected before the first picture. That picture can have a show that makes the desk again. */
  let early: string | undefined;
  const desk = createMemo(on(show, (id) => {
    return createDesk(engine.forShow(id), props.stay.place(id), early, (layout) => { early = layout; });
  }));
  const drawn = createMemo(() => engine.picture() !== undefined);
  createEffect(() => {
    if (!drawn()) return;
    early = undefined;
    props.stay.keep({ show_id: show(), ...desk().place() });
  });
  return (
    <main data-edge={desk().edge()}>
      {desk().views}
      <div class="desk-lines">
        <Bar engine={engine}>{desk().buttons}</Bar>
        {desk().tools}
      </div>
      <footer class="desk-status">
        <p class="status" data-status={engine.connection()} data-frame={desk().frame()} data-testid="status">
          {engine.connection()}
        </p>
        <Show when={!gone() && line()}>
          <p class="show-name" classList={{ label: !unsaved(), refusal: unsaved() }} data-testid="show-name">{line()}</p>
        </Show>
        <p class="label" data-testid="engine">
          {"url" in props.address ? `engine on ${props.address.url.host}` : `not an engine address: ${props.address.unusable}`}
        </p>
        <div aria-live="polite">
          <Show when={!gone() && fault()}>
            <button type="button" id={ENGINE_GONE.by} class="fault-line" data-testid="fault-line" onClick={() => desk().showOutputs()}>
              {fault()}
            </button>
          </Show>
        </div>
        <Show when={gone()}>
          <NoStart />
        </Show>
      </footer>
    </main>
  );
}

/** The page after a fault outside the views, when the desk loads itself no more (A 218). */
function DeskFault(props: { again: () => void }) {
  return (
    <main class="desk-fault">
      <Note colour="danger" role="alert">The desk stopped again after each start. This does not stop the output.</Note>
      <Button label="Show the desk again" onPress={props.again} />
    </main>
  );
}

/** The desk. After a fault outside the views it loads itself again, and after some faults in a row it shows the fault. */
function Page() {
  const address = engineAddress();
  const stay = createStay("url" in address ? address.url.href : address.unusable);
  const fault = () => <DeskFault again={stay.again} />;
  if (stay.stopped) return fault();
  return (
    <ErrorBoundary fallback={(error) => {
      console.error(error);
      return stay.loadAfterFault() ? undefined : fault();
    }}>
      <App address={address}>{(engine) => <DeskWindow engine={engine} address={address} stay={stay} />}</App>
    </ErrorBoundary>
  );
}

render(() => (isOwnWindow() ? <App address={engineAddress()}>{(engine) => <VisualizerWindow engine={engine} />}</App> : <Page />), document.getElementById("root")!);
