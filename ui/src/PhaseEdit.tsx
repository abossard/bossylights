import { type Accessor, createMemo, createUniqueId, Index, onCleanup, onMount, Show, type JSX, type Signal } from "solid-js";
import type { Engine } from "./engine";
import type { Command } from "./engine-api";
import { Button, Handle, offWith, Row, Stack } from "./kit/index";
import { LABELS, type Phase, phaseKey, phaseNumber } from "./Phases";
import { commandError, inputTarget, isTyping } from "./PlaybackControls";
import { barAt, type Bars, barsIn, type Scale, xOf } from "./time-scale";
import { type Transport, transportError } from "./transport";

/** The most and the least room of a border in which the operator can hold it, in px. */
const MOST = 44;
const LEAST = 8;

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
    const error = commandError(await props.engine.command({ CorrectPhase: { change: { Move: { from, to } } } }));
    settle(error === undefined);
    props.say(error ?? "");
  }
  return (
    <Show when={shows()}>
      <div class="timeline-edge" style={{ left: `${x() - room() / 2}px`, width: `${room()}px` }}>
        <Handle
          kind="edge"
          label={`Border at the start of ${props.phase.label} ${phaseNumber(props.phases, props.phase)}`}
          onLift={(dx) => setHeld({ from: props.phase.start_bar, to: dragged(dx) })}
          onDrop={(dx) => void move(dragged(dx))}
          onCancel={letGo}
          onPress={(dx) => props.select(phaseKey(props.phases, dx < 0 ? props.before : props.phase))}
          onNudge={(by) => void move(goes(by))}
        />
      </div>
    </Show>
  );
}

type PhaseChange = Extract<Command, { CorrectPhase: unknown }>["CorrectPhase"]["change"];

interface ToolProps {
  engine: Engine;
  transport: Transport;
  /** The selected phase. `undefined` while no phase is selected. */
  phase: Phase | undefined;
  /** The bars of the beat grid. `undefined` while the song has none. */
  bars: Bars | undefined;
  playhead: number;
  /** Why the song has no phases, or `undefined` while it has them. */
  none: string | undefined;
  /** Whether the keys are for the Timeline. */
  keys: () => boolean;
  held: Held | undefined;
  /** Ends the selection. */
  end: () => void;
  /** Shows why the engine refused the last press. An empty text ends it. */
  say: (reason: string) => void;
  /** What the Timeline says about the selected item. It has one place before the buttons, so another item moves no button. */
  facts: JSX.Element;
  /** The buttons of the Timeline that share the line, after those of the phases. */
  children: JSX.Element;
}

/** One button of the tool line. `run` is `undefined` while the button is off. */
interface Tool {
  label: string;
  /** The key, as the button shows it, and each `KeyboardEvent.key` that presses it. */
  key: string;
  also?: string;
  run: (() => void) | undefined;
}

/**
 * The tool line of the Timeline (PHASE-EDIT): the 5 labels, Accept, Play from 1 bar before, Back to analysis and Delete phase, each with its key. A label goes to the selected phase,
 * and with none to the bar at the Playhead. Escape ends the selection. A button that is off keeps its size: the text before the buttons says why. In a narrow view the line scrolls to the side.
 */
export function PhaseTools(props: ToolProps) {
  const hint = createUniqueId();
  /** The bars, while the song takes a change. */
  const bars = () => (props.engine.ready() && props.none === undefined ? props.bars : undefined);
  const corrected = () => props.phase?.from === "Bossylights";

  async function change(to: PhaseChange) {
    props.say(commandError(await props.engine.command({ CorrectPhase: { change: to } })) ?? "");
  }
  async function playBefore(phase: Phase, every: number) {
    const jumped = transportError(await props.engine.jumpSong(Math.round(Math.max(0, phase.start - every))), "Jump");
    props.say(jumped ?? (await props.transport.press("Play")) ?? "");
  }

  const tools = (): Tool[] => {
    const [grid, phase] = [bars(), props.phase];
    const at = phase?.start_bar ?? (grid && barAt(grid, props.playhead));
    const on = (run: (phase: Phase, grid: Bars) => void) => (grid && phase ? () => run(phase, grid) : undefined);
    return [
      ...LABELS.map((label, place) => ({ label, key: String(place + 1), run: grid && at !== undefined ? () => void change({ Put: { at, label } }) : undefined })),
      { label: "Accept", key: "Y", run: on((phase) => void change({ Put: { at: phase.start_bar, label: phase.label } })) },
      { label: "Play from 1 bar before", key: "P", run: on((phase, grid) => void playBefore(phase, grid.every)) },
      { label: "Back to analysis", key: "B", run: corrected() ? on((phase) => void change({ Back: { at: phase.start_bar } })) : undefined },
      { label: "Delete phase", key: "Backspace", also: "Delete", run: on((phase) => void change({ Delete: { at: phase.start_bar } })) },
    ];
  };
  /** What a label does with no selected phase, and why a button is off. */
  const says = (): string => {
    if (props.none !== undefined) return props.none;
    if (props.phase) return corrected() ? "" : "No correction of Bossylights";
    return props.bars ? `New phase at bar ${barAt(props.bars, props.playhead) + 1}. Press a phase first to use the other buttons.` : "";
  };
  // With no engine, the desk puts each button off.
  const off = (tool: Tool) => offWith(tool.run || !props.engine.ready() ? undefined : { by: hint });

  const key = (event: KeyboardEvent) => {
    const modified = event.ctrlKey || event.metaKey || event.altKey || event.shiftKey;
    if (modified || event.repeat || isTyping(event.target) || !props.keys()) return;
    // While the operator holds a border, Escape gives the border back.
    if (event.key === "Escape") return void (props.held || props.end());
    const pressed = tools().find((tool) => [tool.key, tool.also].some((each) => each?.toLowerCase() === event.key.toLowerCase()));
    if (!pressed?.run) return;
    event.preventDefault();
    pressed.run();
  };
  // On the way down: the border ends its drag on Escape before the key comes back up to the window.
  onMount(() => window.addEventListener("keydown", key, true));
  onCleanup(() => window.removeEventListener("keydown", key, true));

  return (
    <Stack>
      <Row kind="line">
        <div class="timeline-panel">
          <span id={hint}>{says()}</span>
          {props.facts}
        </div>
        <Row>
          <Index each={tools()}>{(tool) => <Button label={tool().label} sub={`Key ${tool().key}`} {...off(tool())} onPress={() => tool().run?.()} />}</Index>
          {props.children}
        </Row>
      </Row>
    </Stack>
  );
}
