import { type Accessor, createMemo, Index, onCleanup, onMount, Show, type Signal } from "solid-js";
import type { Engine } from "./engine";
import type { Command } from "./engine-api";
import { Button, Handle, offWith } from "./kit/index";
import { LABELS, type Phase, phaseKey } from "./Phases";
import { inputTarget, isTyping } from "./PlaybackControls";
import { commandError } from "./refusals";
import { barAt, type Bars, barsIn, type Scale, xOf } from "./time-scale";
import { type Transport, transportError } from "./transport";

/** The most and the least room of a border in which the operator can hold it, in px. */
const MOST = 44;
const LEAST = 8;

/** What the desk says about a song whose corrections are only in the show file. */
export const NOT_SAVED = "Not saved";
const NO_CHANGES = "No changes";

/** The border that the operator holds, by the bar where it is, and the bar where it goes. Both count from 0. */
export interface Held {
  from: number;
  to: number;
}

interface Props {
  engine: Engine;
  phases: Phase[];
  bars: Bars;
  scale: Scale;
  held: Signal<Held | undefined>;
  /** Selects the phase with this key. */
  select: (key: string) => void;
  /** Shows why the engine refused the last change. An empty text ends it. */
  say: (reason: string) => void;
}

/** The borders of the phases on the Timeline (PHASE-EDIT): one at the start of each phase but the first, and a line at the bar where the border goes that the operator holds. */
export function PhaseEdges(props: Props) {
  const session = createMemo(() => props.engine.ready() ? Symbol() : undefined);
  return (
    <div class="timeline-edges">
      <Index each={props.phases.slice(1)}>{(phase, at) => <Edge {...props} session={session} before={props.phases[at]} phase={phase()} />}</Index>
      <Show when={props.held[0]()}>{(held) => <div class="timeline-target" style={{ left: `${xOf(props.scale, props.bars.first + held().to * props.bars.every)}px` }} />}</Show>
    </div>
  );
}

/** One border: a drag moves it, an arrow key moves it by 1 bar, and a press selects the phase on that side of its line. Nothing goes to the engine before the operator lets go. A border with little room is not there. */
function Edge(props: Props & { session: Accessor<symbol | undefined>; before: Phase; phase: Phase }) {
  const [held, setHeld] = props.held;
  const holds = () => held()?.from === props.phase.start_bar;
  const letGo = () => setHeld(undefined);
  onCleanup(() => {
    if (holds()) letGo();
  });

  const width = (phase: Phase) => xOf(props.scale, phase.end) - xOf(props.scale, phase.start);
  const room = () => Math.min(MOST, width(props.before) / 2, width(props.phase) / 2);
  const x = () => xOf(props.scale, props.phase.start);
  const shows = () => holds() || (room() >= LEAST && x() >= 0 && x() <= props.scale.width);

  // An arrow key repeats before the picture shows the last change: the next change starts from the bar that this one gave.
  const target = inputTarget<number>({ engine: props.engine, session: props.session });
  const bar = () => target.read(props.phase.start_bar);
  /** The bar that is `by` bars from the border. Each phase beside the border keeps 1 bar. */
  const goes = (by: number) => Math.max(props.before.start_bar + 1, Math.min(props.phase.end_bar - 1, bar() + by));
  const dragged = (dx: number) => goes(barsIn(props.scale, props.bars, dx));

  async function move(to: number) {
    letGo();
    const from = bar();
    if (to === from) return;
    const settle = target.expect(to);
    const error = commandError(await props.engine.command({ CorrectPhase: { change: { Move: { from, to } } } }), "song");
    settle(error === undefined);
    props.say(error ?? "");
  }
  return (
    <Show when={shows()}>
      <div class="timeline-edge" style={{ left: `${x() - room() / 2}px`, width: `${room()}px` }}>
        <Handle
          kind="edge"
          label={`Border at the start of ${props.phase.label} ${props.phase.number}`}
          onLift={(dx) => setHeld({ from: props.phase.start_bar, to: dragged(dx) })}
          onDrop={(dx) => void move(dragged(dx))}
          onCancel={letGo}
          onPress={(dx) => props.select(phaseKey(dx < 0 ? props.before : props.phase))}
          onNudge={(by) => void move(goes(by))}
        />
      </div>
    </Show>
  );
}

/**
 * Save and Discard in the foot of the Timeline (PHASE-SAVE). Save writes the corrections of the open song into the file that Musicky reads too, and Discard goes back to the last Save. `none` is
 * why the desk cannot save, and `hint` is the id of the line that says it. Both have no key, because S is Snap in other programs.
 */
export function SaveTools(props: { engine: Engine; draft: boolean; none: string | undefined; hint: string; say: (reason: string) => void }) {
  async function save() {
    const reply = await props.engine.saveCorrections();
    props.say(reply === "Failed" ? "The desk did not save the corrections. Try again." : (commandError(reply) ?? ""));
  }
  const discard = async () => props.say(commandError(await props.engine.command("DiscardCorrections"), "song") ?? "");
  const unchanged = () => (props.draft ? undefined : NO_CHANGES);
  return (
    <>
      <Button label="Save" sub={NOT_SAVED} holds={[NOT_SAVED, NO_CHANGES]} {...offWith(unchanged() ?? (props.none === undefined ? undefined : { by: props.hint }))} onPress={() => void save()} />
      <Button label="Discard" holds={[NO_CHANGES]} {...offWith(unchanged())} onPress={() => void discard()} />
    </>
  );
}

type PhaseChange = Extract<Command, { CorrectPhase: unknown }>["CorrectPhase"]["change"];

interface ToolProps {
  engine: Engine;
  transport: Transport;
  /** The selected phase. `undefined` while no phase is selected. */
  phase: Phase | undefined;
  /** Whether a cue is selected. The 4 buttons that need a phase then go, and the buttons of `CueTools` are first in the tool line. */
  cue: boolean;
  /** The bars of the beat grid. `undefined` while the song has none. */
  bars: Bars | undefined;
  playhead: number;
  /** Why the song takes no label, or `undefined` while it takes them. */
  none: string | undefined;
  /** The id of the text of `phaseSays`. */
  hint: string;
  /** Whether the keys are for the Timeline. */
  keys: () => boolean;
  /** What Escape does: it ends the selection. */
  end: () => void;
  /** Shows why the engine refused the last press. An empty text ends it. */
  say: (reason: string) => void;
}

/** One button of the tool line. `run` is `undefined` while the button is off. */
interface Tool {
  label: string;
  /** The key, as the button shows it, and each `KeyboardEvent.key` that presses it. */
  key: string;
  also?: string;
  run: (() => void) | undefined;
}

/** Whether the operator corrected `phase`. */
const isCorrected = (phase: Phase | undefined): boolean => phase?.from === "Bossylights";

/** What a label does with no selected phase, and why a button of `PhaseTools` is off. `first`: the song has no phase yet. */
export function phaseSays({ none, first, phase, cue, bars, playhead }: Pick<ToolProps, "none" | "phase" | "cue" | "bars" | "playhead"> & { first: boolean }): string {
  if (none !== undefined) return none;
  if (phase) return isCorrected(phase) ? "" : "No correction of Bossylights";
  if (first) return "New phase over the full song";
  return bars ? `New phase at bar ${barAt(bars, playhead) + 1}.${cue ? "" : " Press a phase first to use the other buttons."}` : "";
}

/**
 * The buttons of the tool line of the Timeline for the phases (PHASE-EDIT): the 5 labels, Accept, Play from 1 bar before, Back to analysis and Delete phase, each with its key. A label goes to the selected phase,
 * and with none to the bar at the Playhead. Escape ends the selection. A button that is off keeps its size: the text of `phaseSays` says why.
 */
export function PhaseTools(props: ToolProps) {
  /** The bars, while the song takes a change. */
  const bars = () => (props.engine.ready() && props.none === undefined ? props.bars : undefined);

  async function send(command: Command) {
    props.say(commandError(await props.engine.command(command), "song") ?? "");
  }
  const change = (to: PhaseChange) => send({ CorrectPhase: { change: to } });
  async function playBefore(phase: Phase, every: number) {
    const jumped = transportError(await props.engine.jumpSong(Math.round(Math.max(0, phase.start - every))), "Jump");
    props.say(jumped ?? (await props.transport.press("Play")) ?? "");
  }

  const tools = (): Tool[] => {
    const [grid, phase] = [bars(), props.phase];
    const on = (run: (phase: Phase, grid: Bars) => void) => (grid && phase ? () => run(phase, grid) : undefined);
    const put = (label: Phase["label"]) => (phase ? change({ Put: { at: phase.start_bar, label } }) : send({ LabelPlayhead: { label } }));
    const labels = LABELS.map((label, place) => ({ label, key: String(place + 1), run: grid && (() => void put(label)) }));
    if (props.cue) return labels;
    return [
      ...labels,
      { label: "Accept", key: "Y", run: on((phase) => void change({ Put: { at: phase.start_bar, label: phase.label } })) },
      { label: "Play from 1 bar before", key: "P", run: on((phase, grid) => void playBefore(phase, grid.every)) },
      { label: "Back to analysis", key: "B", run: isCorrected(props.phase) ? on((phase) => void change({ Back: { at: phase.start_bar } })) : undefined },
      { label: "Delete phase", key: "Backspace", also: "Delete", run: on((phase) => void change({ Delete: { at: phase.start_bar } })) },
    ];
  };
  // With no engine, the desk puts each button off.
  const off = (tool: Tool) => offWith(tool.run || !props.engine.ready() ? undefined : { by: props.hint });

  const key = (event: KeyboardEvent) => {
    const modified = event.ctrlKey || event.metaKey || event.altKey || event.shiftKey;
    if (modified || event.repeat || isTyping(event.target) || !props.keys()) return;
    if (event.key === "Escape") return props.end();
    const pressed = tools().find((tool) => [tool.key, tool.also].some((each) => each?.toLowerCase() === event.key.toLowerCase()));
    if (!pressed?.run) return;
    event.preventDefault();
    pressed.run();
  };
  // On the way down: a border or a cue ends its drag on Escape before the key comes back up to the window.
  onMount(() => window.addEventListener("keydown", key, true));
  onCleanup(() => window.removeEventListener("keydown", key, true));

  return <Index each={tools()}>{(tool) => <Button label={tool().label} sub={`Key ${tool().key}`} {...off(tool())} onPress={() => tool().run?.()} />}</Index>;
}
