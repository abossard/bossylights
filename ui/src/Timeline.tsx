import { createEffect, createMemo, createResource, createSignal, createUniqueId, For, Index, on, onCleanup, onMount, Show, type Signal } from "solid-js";
import { AllGrids } from "./AllGrids";
import type { Engine } from "./engine";
import type { Mode } from "./Execute";
import { Block, Button, Note, Row, View } from "./kit/index";
import { DetailRows, energyFacts } from "./PhaseDetail";
import { type Held, PhaseEdges, phaseSays, PhaseTools, SaveTools } from "./PhaseEdit";
import { cannotSave, NO_SONG, noPhases, phasePlaces, phasesIn, PhaseStrip, selectedAfter } from "./Phases";
import { notSaved, openSongData, openSongOf, type Song } from "./picture";
import { isTyping } from "./PlaybackControls";
import { commandError } from "./refusals";
import { fixtureOf } from "./selection";
import { cueHand, CueTools, NewCues } from "./SongCues";
import { cueKey, cuePlaces } from "./song-cues";
import { barsOfGrid, type BeatGrid, exactTime, shownLength, songLength, startBeat } from "./song-time";
import { boxOf, followed, lineCount, linesOf, type Placed, type Scale, scrolled, sizeOf, type Span, spanAt, ticksOf, timeAt, xOf, zoomed } from "./time-scale";
import { lanesOf, type Names, shownActions, tracedLanes, newRowBy } from "./take";
import { TakeChoices, TakeFacts, takeHand, TakeTools } from "./TakeEdit";
import { TakeLanes } from "./TakeLanes";
import { TakeList } from "./TakeList";
import { place, TimelineRow } from "./TimelineRow";
import { type Transport, transportError } from "./transport";
import { drawingLoad, Stems, Waveform } from "./Waveform";

/** A pinch of WebKit: `scale` is the whole change since the start of the gesture. */
type Gesture = MouseEvent & { scale: number };

/** For a memo of a part of the picture: each picture brings new objects, so only other content is a change. */
const BY_CONTENT = { equals: (was: unknown, now: unknown) => JSON.stringify(was) === JSON.stringify(now) };

/**
 * The view Timeline: the open song on one time scale, with the rows Whole song, Time and Bar, Waveform, Phases and Cues and one Playhead (TIMELINE-VIEW).
 * A press on a phase or a cue selects it and sends nothing. The tool line in the foot corrects the phases (PHASE-EDIT), while a cue is selected it edits the cue (SONG-CUES), and while actions of the take are selected it edits them (RECORD-LIVE). Its buttons Add a cue and Record as cue make new cues. A press on the time of the other rows is the one command of the view: Jump moves the Playhead there.
 * Control or Command and the wheel, or a pinch, zoom at the pointer. Two fingers, or Shift and the wheel, scroll. The button Whole song and the key F show the whole
 * song, and then the part from before. Each song starts with the whole song and no selection. The line Load reports the drawings of the rows.
 * Record live, key R, records what the operator does while the Playhead runs (RECORD-LIVE). A row for each thing below the row Cues shows it, and with Actions, key L, a list in place of these rows.
 * A press on an action selects it, and a drag moves it. A drag also moves a cue or one of its ends, to a bar or with Shift to the exact place.
 * It is a canvas: the rows are its body and scroll when they have no room. A strip has the rows Time and Bar and Phases.
 * The button Detail and the key E show 5 more rows with what each source says (PHASE-EDIT). Detail starts off and stays for the next song.
 * The button All grids and the key G show the row Grids in the same way: the bars of each source with a beat grid, where a press selects the grid of the song (PHASE-GRID).
 */
export function Timeline(props: { engine: Engine; transport: Transport; arranging: boolean; mode: Signal<Mode | undefined> }) {
  const song = createMemo(() => openSongOf(props.engine.picture()));
  const drawing = drawingLoad();
  const detailed = createSignal(false);
  const gridded = createSignal(false);
  return (
    <Show when={song()} fallback={<View name="Timeline" canvas><Note>{NO_SONG}</Note></View>}>
      {(open) => (
        <Show when={open().hash} keyed>
          {(_hash) => <SongLine {...props} song={open()} drawing={drawing} detailed={detailed} gridded={gridded} />}
        </Show>
      )}
    </Show>
  );
}

/** The blocks of a row: one for each thing that the span shows, on its line of `lines`, one line for all with no `lines`. Index and not For: new data keeps each block, so a press that is down on it still selects it. */
function Blocks(props: { places: Placed[]; lines?: number[]; scale: Scale; selected: string | undefined; select: (key: string) => void }) {
  const count = () => props.lines && lineCount(props.lines);
  return (
    <Index each={props.places}>
      {(each, at) => (
        <Show when={boxOf(props.scale, each().start, each().end)}>
          {(box) => (
            <div class="timeline-block" data-word={each().word} data-changed={each().changed || undefined} style={{ ...place(box()), "--line": props.lines?.[at], "--lines": count() }}>
              <Block local kind="bar" label={each().name} colour={each().colour ?? "plain"} standing={props.selected === each().key ? "picked" : "plain"} onPress={() => props.select(each().key)} />
            </div>
          )}
        </Show>
      )}
    </Index>
  );
}

/** The line of the Playhead at `ms` on `scale`. A Playhead outside the scale has no line. */
function PlayheadLine(props: { class: string; scale: Scale; ms: number }) {
  return (
    <Show when={props.ms >= props.scale.from && props.ms <= props.scale.to}>
      <div class={props.class} aria-hidden="true" style={{ left: `${xOf(props.scale, props.ms)}px` }} />
    </Show>
  );
}

/** What the panel says about the selected item: its time, its Bar . Beat, its length and its own facts. */
function factsOf(item: Placed, grid: BeatGrid | undefined): [string, string][] {
  const at = grid && startBeat(grid, item.start);
  const bars = grid && Math.round(((item.end - item.start) / barsOfGrid(grid).every) * 10) / 10;
  const seconds = `${((item.end - item.start) / 1000).toFixed(1)} s`;
  return [
    ["Time", exactTime(item.start)],
    ...(at ? [["Bar . Beat", at] as [string, string]] : []),
    ["Length", bars === undefined ? seconds : `${seconds}, ${bars} ${bars === 1 ? "bar" : "bars"}`],
    ...item.facts,
  ];
}

/** The view with one open song. It owns the span that shows and the selection. */
function SongLine(props: { engine: Engine; transport: Transport; arranging: boolean; mode: Signal<Mode | undefined>; song: Song; drawing: ReturnType<typeof drawingLoad>; detailed: Signal<boolean>; gridded: Signal<boolean> }) {
  const [width, setWidth] = createSignal(0);
  const [selected, setSelected] = createSignal<string>();
  const [reason, setReason] = createSignal("");
  const held = createSignal<Held>();
  const playhead = createMemo(() => props.engine.picture()?.open_song.playhead ?? 0);
  const perform = createMemo(() => props.engine.picture()?.open_song.perform ?? false);
  // A frame of the Playhead changes only its line, and the data of another song changes nothing here.
  const data = createMemo(() => props.song.data, undefined, BY_CONTENT);
  /** The data of the song with no correction: the waveform and what each source says are from this. */
  const read = createMemo(() => openSongData(props.engine.picture())?.data, undefined, BY_CONTENT);
  const grid = createMemo(() => props.song.grid ?? undefined, undefined, BY_CONTENT);
  // The desk reads both when the song opens, and again when its data changes. They are large, so no picture has them. After a lost connection it reads them again, because a read can fail with the connection.
  const reads = () => props.engine.ready() && read();
  const [wave] = createResource(reads, () => props.engine.waveform(props.song.hash).catch(() => undefined));
  const [detail] = createResource(reads, () => props.engine.detail(props.song.hash).catch(() => undefined));
  const [detailed, setDetailed] = props.detailed;
  const [gridded, setGridded] = props.gridded;
  const allGrids = createMemo(() => props.song.all_grids, undefined, BY_CONTENT);
  // each picture has the same object until Record live changes
  const live = createMemo(() => props.engine.picture()?.record_live);
  const runs = createMemo(() => props.engine.picture()?.open_song.runs ?? false);
  const takes = createMemo(() => live()?.takes ?? []);
  const takeNumber = () => takes().find(({ plays }) => plays)?.take;
  const hand = takeHand({ engine: props.engine, take: createMemo(() => live()?.take ?? undefined), number: takeNumber, say: setReason });
  const actions = createMemo(() => shownActions(hand.take(), live()?.tail ?? []));
  /** The action with which Record live just made a row: the rows, or the list, bring it into view. */
  const added = createMemo(on(actions, (now, before) => before && newRowBy(now, before)));
  const pickedActions = createMemo(() => actions().filter(({ place }) => place !== undefined && hand.places().includes(place)));
  const picksActions = createMemo(() => pickedActions().length > 0);
  const soloGroups = createMemo(() => props.engine.picture()?.solo_groups);
  const groupOf = (stack: number | undefined) => soloGroups()?.find((each) => each.stack === stack)?.group;
  /** The number of the take of Compare. */
  const [compared, setCompared] = createSignal<number>();
  // The other take has a thing on at other times after a change of a cue stack, of the data of the song or of its grid.
  const savedCues = createMemo(() => props.engine.picture()?.cues);
  const [other] = createResource(
    () => {
      const number = compared();
      return number !== undefined && props.engine.ready() && { number, takes: takes(), savedCues: savedCues(), data: data(), grid: grid() };
    },
    ({ number }) => props.engine.take(props.song.hash, number).catch(() => undefined),
  );
  const others = createMemo(() => {
    const found = compared() === undefined ? undefined : other.latest;
    return found ? lanesOf(shownActions(found.take, []), found.times, groupOf) : [];
  });
  const lanes = createMemo(() => tracedLanes(lanesOf(actions(), live()?.times ?? [], groupOf), others()));
  const [listed, setListed] = createSignal(false);
  const takeRows = () => (listed() ? 1 : lanes().length);
  const show = createMemo(() => props.engine.picture()?.song_cues.find((each) => each.song === props.song.hash));
  const phases = createMemo(() => phasePlaces(data()));
  const stackName = (stack: number) => props.engine.picture()?.cues.find((each) => each.stack === stack)?.name ?? `Cue stack ${stack}`;
  const names: Names = { stack: stackName, fixture: (member) => fixtureOf(member, props.engine.picture()?.patch ?? [])?.name ?? "Not in the show" };
  const songCues = createMemo(() => show()?.cues ?? [], undefined, BY_CONTENT);
  const length = createMemo(() => shownLength(props.song, Math.max(playhead(), actions().at(-1)?.at ?? 0, ...songCues().map(({ time, length }) => time + (length ?? 0)))));
  const whole = (): Span => spanAt(0, length(), length());
  const [span, setSpan] = createSignal(whole());
  const scale = createMemo<Scale>(() => ({ ...span(), width: width() }));
  /** The scale of the row Whole song. */
  const full = createMemo<Scale>(() => ({ ...whole(), width: width() }));
  /** The bars of the beat grid, or `undefined` while the song has none. */
  const bars = () => {
    const found = grid();
    return found && barsOfGrid(found);
  };
  /** Why the song takes no label: it has no bars. */
  const noBars = () => (bars() ? undefined : noPhases(props.song.data));
  const cuesInHand = cueHand({ engine: props.engine, cues: songCues, bars, length, select: setSelected, say: setReason });
  const cues = createMemo(() => cuePlaces(cuesInHand.cues(), length(), stackName));
  const cueLines = createMemo(() => linesOf(cues()));
  const picked = createMemo(() => [...phases(), ...cues()].find((each) => each.key === selected()));
  const pickedPhase = () => phasesIn(data())[phases().findIndex((each) => each.key === selected())];
  const pickedCue = () => cuesInHand.cues().find((each) => cueKey(each.cue) === selected());
  const adding = () => props.mode[0]()?.tool === "cue";
  const ticks = createMemo(() => ticksOf(scale(), bars()));

  createEffect(on(phases, (now, before) => {
    if (before) setSelected((key) => selectedAfter(key, before, now));
  }));
  /** Ends the selection of a phase or a cue. While the operator holds a border or a cue, Escape gives that back, and the selection stays. */
  function endSelection() {
    if (!held[0]() && !cuesInHand.drags()) setSelected(undefined);
  }

  // The time of a recording grows and gets shorter: the whole song stays whole.
  createEffect(on(length, (now, before) => {
    if (before !== undefined) setSpan((was) => (sizeOf(was) >= before ? whole() : spanAt(was.from, sizeOf(was), now)));
  }));

  createEffect(() => {
    if (!takes().some(({ take, plays }) => take === compared() && !plays)) setCompared(undefined);
  });

  // The Playhead that leaves the span turns the page. A change of the span by the operator turns nothing, and no page turns away from a border, a cue or an action that the operator holds.
  createEffect(on(playhead, (now, before) => {
    if (before !== undefined && !held[0]() && !cuesInHand.drags() && !hand.drags()) setSpan((was) => followed(was, before, now, length()));
  }));

  // Only one thing is selected: a phase or a cue, or actions of the take.
  createEffect(() => {
    if (selected() !== undefined) hand.end();
  });
  createEffect(() => {
    if (hand.places().length > 0) setSelected(undefined);
  });

  // The engine refuses Jump while PERFORM is on, so the reason goes when PERFORM changes.
  createEffect(on(perform, () => setReason(""), { defer: true }));

  const showsWhole = () => sizeOf(span()) >= length();
  /** The span before the last press on Whole song. */
  let before: Span | undefined;
  function toggleWhole() {
    if (!showsWhole()) {
      before = span();
      setSpan(whole());
      return;
    }
    const every = bars()?.every;
    const size = every ? 32 * every : 60_000;
    setSpan(before ?? spanAt(playhead() - size / 2, size, length()));
  }

  async function jump(x: number) {
    const at = Math.round(Math.max(0, Math.min(length(), timeAt(scale(), x))));
    setReason(transportError(await props.engine.jumpSong(at), "Jump") ?? "");
  }

  async function recordLive() {
    setReason(commandError(await props.engine.recordLive(!live()?.on)) ?? "");
  }
  /** Why the song does not play what the operator did last. */
  const unplayed = () => {
    const refused = live()?.refused;
    return refused ? `The song does not play the last take. ${commandError({ Refused: { reason: refused } }) ?? ""}` : undefined;
  };

  let lane!: HTMLDivElement;
  function measure(element: HTMLDivElement) {
    lane = element;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(element);
    onCleanup(() => observer.disconnect());
  }

  /** The x of the pointer on the time scale. */
  const pointer = (event: MouseEvent) => Math.max(0, Math.min(width(), event.clientX - lane.getBoundingClientRect().left));
  const zoom = (x: number, factor: number) => setSpan((was) => zoomed(was, timeAt({ ...was, width: width() }, x), factor, length()));
  function wheel(event: WheelEvent) {
    if (event.ctrlKey || event.metaKey) {
      event.preventDefault();
      zoom(pointer(event), Math.exp(Math.max(-60, Math.min(60, event.deltaY)) * 0.01));
      return;
    }
    const dx = event.shiftKey ? event.deltaX || event.deltaY : event.deltaX;
    if (!event.shiftKey && Math.abs(dx) <= Math.abs(event.deltaY)) return;
    event.preventDefault();
    setSpan((was) => scrolled(was, (dx / width()) * sizeOf(was), length()));
  }
  // The app window is WebKit: it gives a pinch as a gesture and not as a wheel.
  let pinched = 1;
  function pinchStart(event: Event) {
    event.preventDefault();
    pinched = 1;
  }
  function pinch(event: Event) {
    event.preventDefault();
    const { scale: factor } = event as Gesture;
    zoom(pointer(event as Gesture), pinched / factor);
    pinched = factor;
  }
  function gestures(rows: HTMLDivElement) {
    const listeners = [["wheel", wheel], ["gesturestart", pinchStart], ["gesturechange", pinch]] as [string, EventListener][];
    for (const [type, listener] of listeners) rows.addEventListener(type, listener, { passive: false });
    onCleanup(() => {
      for (const [type, listener] of listeners) rows.removeEventListener(type, listener);
    });
  }

  /** Whether the keys of the tool line are for the Timeline: Arrange is off, and the view shows, so it has a width. */
  const keys = () => !props.arranging && width() > 0;
  const toggles: Record<string, () => void> = { f: toggleWhole, e: () => setDetailed((on) => !on), g: () => setGridded((on) => !on), r: () => void recordLive(), l: () => setListed((on) => !on) };
  const key = (event: KeyboardEvent) => {
    const modified = event.ctrlKey || event.metaKey || event.altKey || event.shiftKey;
    const toggle = toggles[event.key.toLowerCase()];
    if (!toggle || modified || event.repeat || isTyping(event.target) || !keys()) return;
    event.preventDefault();
    toggle();
  };
  onMount(() => window.addEventListener("keydown", key));
  onCleanup(() => window.removeEventListener("keydown", key));

  const hint = createUniqueId();
  const saveHint = createUniqueId();
  const draft = createMemo(() => notSaved(props.engine.picture()?.song_phases, props.song));
  /** Why Save is off, for a song with something to edit. `data` says "Read" for each song with a draft, so this asks `read`. */
  const noSave = () => (draft() || bars() ? cannotSave(read() ?? "Reading") : undefined);
  /** What the desk says about the selected thing, the border that the operator holds and the load of the drawings. Why a button is off comes first, because only the start of this text shows at 1280 px. */
  const Facts = () => (
    <>
      <Show when={noSave()}>{(why) => <span id={saveHint}>{why()}</span>}</Show>
      <Show when={adding()}><span role="status">Press cue stacks in Execute, then Add a cue.</span></Show>
      <Show when={picksActions()} fallback={<span id={hint}>{phaseSays({ none: noBars(), first: phases().length === 0, phase: pickedPhase(), cue: pickedCue() !== undefined, bars: bars(), playhead: playhead() })}</span>}>
        <TakeFacts hand={hand} actions={pickedActions()} grid={grid()} names={names} />
      </Show>
      <Show when={held[0]()}>{(border) => <strong>Bar {border().to + 1}</strong>}</Show>
      <Show when={picked()} fallback={<Show when={!picksActions()}><small>Press a phase or a cue to see its time.</small></Show>}>
        {(item) => (
          <>
            <strong>{item().name}</strong>
            <For each={[...factsOf(item(), grid()), ...energyFacts(detail.latest, pickedPhase())]}>
              {([name, value]) => (
                <span>
                  <small class="label">{name}</small> {value}
                </span>
              )}
            </For>
          </>
        )}
      </Show>
      <Show when={props.drawing.line()}>
        {(line) => (
          <span>
            <small class="label" aria-hidden="true">Load</small> <span role="group" aria-label="Load">{line()}</span>
          </span>
        )}
      </Show>
    </>
  );

  return (
    <View
      name="Timeline"
      canvas
      refused={reason() || unplayed()}
      foot={
        <div class="timeline-foot">
          <div class="timeline-panel">
            <Facts />
          </div>
          <Row kind="line">
            <Row>
              {/* The buttons of a selected cue are first, so they are in view (CUE-TOOLS-IN-VIEW). */}
              <Show when={!picksActions() && pickedCue()}>
                {(cue) => <Show when={picked()}>{(place) => <CueTools engine={props.engine} hand={cuesInHand} cue={cue()} place={place()} keys={keys} />}</Show>}
              </Show>
              <NewCues engine={props.engine} hand={cuesInHand} mode={props.mode} keys={keys} />
              <Show
                when={picksActions()}
                fallback={
                  <PhaseTools
                    engine={props.engine}
                    transport={props.transport}
                    phase={pickedPhase()}
                    cue={pickedCue() !== undefined}
                    bars={bars()}
                    playhead={playhead()}
                    none={noBars()}
                    hint={hint}
                    keys={keys}
                    end={endSelection}
                    say={setReason}
                  />
                }
              >
                <TakeTools engine={props.engine} hand={hand} number={takeNumber()} grid={grid()} length={length()} names={names} mode={props.mode} keys={keys} />
              </Show>
            </Row>
          </Row>
          <Row>
            <Button
              kind="toggle"
              colour="danger"
              label="Record live"
              sub={live()?.on ? (runs() ? "Records" : "Waits for Play") : "Key R"}
              holds={["Waits for Play"]}
              state={live()?.on ? "on" : "off"}
              onPress={toggles.r}
            />
            <Button local kind="toggle" label="Actions" sub="Key L" state={listed() ? "on" : "off"} onPress={toggles.l} />
            <SaveTools engine={props.engine} draft={draft()} none={noSave()} hint={saveHint} say={setReason} />
            <Button local kind="toggle" label="Whole song" sub="Key F" state={showsWhole() ? "on" : "off"} onPress={toggleWhole} />
            <Button local kind="toggle" label="All grids" sub="Key G" state={gridded() ? "on" : "off"} onPress={toggles.g} />
            <Button local kind="toggle" label="Detail" sub="Key E" state={detailed() ? "on" : "off"} onPress={toggles.e} />
          </Row>
        </div>
      }
    >
      <div class="timeline-rows" data-take-rows={takeRows() || undefined} style={{ "--cue-lines": lineCount(cueLines()), "--takes": takeRows() }} ref={gestures}>
        <TimelineRow
          tall
          name="Whole song"
          onPress={(x) => setSpan((was) => spanAt(timeAt(full(), x) - sizeOf(was) / 2, sizeOf(was), length()))}
        >
          <PhaseStrip data={data()} />
          <Show when={boxOf(full(), span().from, span().to)}>{(box) => <div class="timeline-frame" style={place(box())} />}</Show>
          <PlayheadLine class="timeline-at" scale={full()} ms={playhead()} />
        </TimelineRow>
        <TimelineRow name="Time and Bar" head={null} ref={measure} onPress={(x) => void jump(x)}>
          <Index each={ticks()}>
            {(tick) => (
              <Show when={boxOf(scale(), tick().ms, tick().end)}>
                {(box) => (
                  <span class="timeline-tick" style={place(box())}>
                    {songLength(tick().ms)} <small class="label">{tick().bar}</small>
                  </span>
                )}
              </Show>
            )}
          </Index>
        </TimelineRow>
        <TimelineRow
          tall
          name="Waveform"
          head={<Stems />}
          onPress={(x) => void jump(x)}
        >
          <Waveform wave={wave} grid={grid()} scale={scale()} onDrawn={props.drawing.count} />
        </TimelineRow>
        <TimelineRow name="Phases" onPress={(x) => void jump(x)}>
          <Blocks places={phases()} scale={scale()} selected={selected()} select={setSelected} />
          <Show when={bars()}>{(bars) => <PhaseEdges engine={props.engine} phases={phasesIn(data())} bars={bars()} scale={scale()} held={held} select={setSelected} say={setReason} />}</Show>
        </TimelineRow>
        <TimelineRow tall name="Cues" onPress={(x) => void jump(x)} grip={(at) => cuesInHand.grip(cues(), cueLines(), scale(), at)}>
          <Blocks places={cues()} lines={cueLines()} scale={scale()} selected={selected()} select={setSelected} />
        </TimelineRow>
        <Show when={gridded()}>
          <AllGrids engine={props.engine} grids={allGrids()} data={props.song.data} scale={scale()} onPress={(x) => void jump(x)} onDrawn={props.drawing.count} say={setReason} />
        </Show>
        <Show when={detailed()}>
          <DetailRows detail={detail} wave={wave} scale={scale()} bars={bars()} length={length()} onPress={(x) => void jump(x)} onDrawn={props.drawing.count} />
        </Show>
        <TakeChoices engine={props.engine} takes={takes()} say={setReason} compared={compared()} compare={setCompared} />
        <Show when={listed()} fallback={<TakeLanes engine={props.engine} lanes={lanes()} added={added()} hand={hand} names={names} scale={scale()} playhead={playhead()} length={length()} onPress={(x) => void jump(x)} onDrawn={props.drawing.count} />}>
          <TakeList actions={actions()} added={added()} hand={hand} grid={grid()} phases={phasesIn(data())} names={names} />
        </Show>
        <PlayheadLine class="timeline-playhead" scale={scale()} ms={playhead()} />
      </div>
    </View>
  );
}
