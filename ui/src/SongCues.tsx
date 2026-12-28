import { type Accessor, createEffect, createMemo, createSignal, on, onCleanup, onMount, type Setter, type Signal } from "solid-js";
import type { Command } from "./engine-api";
import type { Engine } from "./engine";
import type { Mode } from "./Execute";
import { Button, type DragEnds } from "./kit/index";
import { isTyping } from "./PlaybackControls";
import { commandError } from "./refusals";
import { cueAfter, cueGrip, cueKey, cueMoved, type CuePlace, type Cues, withHeld } from "./song-cues";
import { runsOfPlaces } from "./take";
import { type Bars, lineCount, type Placed, type Scale, sizeOf, snapOf, xOf } from "./time-scale";
import type { Spot } from "./TimelineRow";

/** The cues of the open song and the edits of them (SONG-CUES). */
export interface CueHand {
  /** The cues, as the hand has them. */
  cues: Accessor<Cues>;
  /** What a drag and a press do at a place of the row Cues, which shows `places` on `lines`. */
  grip: (places: Placed[], lines: number[], scale: Scale, at: Spot) => DragEnds | undefined;
  /** Adds, copies or deletes cues. A cue can then have another number, so until the cues show the change, no other press changes one. The last new cue is selected. */
  change: (command: Command) => void;
  pin: (cue: number, on: boolean) => void;
  /** Moves the cue at `was` by `by` bars, or by 1 s for each while the song has no bars. */
  nudge: (cue: number, was: Placed, by: number) => void;
  /** Whether a drag runs. */
  drags: Accessor<boolean>;
}

/** Sends `command` and shows why the engine refused it. An empty text ends the last reason. */
async function ask(props: { engine: Engine; say: (reason: string) => void }, command: Command): Promise<boolean> {
  const error = commandError(await props.engine.command(command), "song");
  props.say(error ?? "");
  return error === undefined;
}

/** The hand on the cues `cues` of the open song, which has `length` ms. */
export function cueHand(props: { engine: Engine; cues: Accessor<Cues>; bars: Accessor<Bars | undefined>; length: Accessor<number>; select: Setter<string | undefined>; say: (reason: string) => void }): CueHand {
  /** Where the hand put a cue, up to the cues that the engine then gives. */
  const [held, setHeld] = createSignal<CuePlace>();
  const [drags, setDrags] = createSignal(false);
  /** What the last `change` waits for: the answer of the engine, and then the cues that show it. An earlier edit can show in between, and it leaves the number of cues as it is. */
  let waits: "answer" | "cues" | undefined;
  createEffect(on(props.cues, (now, before) => {
    setHeld(undefined);
    if (!before) return;
    const made = waits !== undefined;
    props.select((key) => cueAfter(key, before, now, made));
    if (waits === "cues" || now.length !== before.length) waits = undefined;
  }));

  async function put(was: { start: number; end: number }, to: CuePlace) {
    if (waits || (to.start === was.start && to.end === was.end)) return setHeld(undefined);
    setHeld(to);
    const done = await ask(props, { EditSongCues: { edit: { Place: to } } });
    if (!done) setHeld((now) => (now === to ? undefined : now));
  }
  return {
    cues: () => withHeld(props.cues(), held()),
    grip: (places, lines, scale, at) => {
      const found = cueGrip(places, lines, lineCount(lines), (ms) => xOf(scale, ms), at);
      if (!found) return undefined;
      const [of, was] = [props.cues(), places[found.at]];
      const { cue } = withHeld(of, held())[found.at];
      const to = (dx: number): CuePlace => ({ cue, ...cueMoved(was, found.part, (dx / scale.width) * sizeOf(scale), snapOf(props.bars(), at.shift), props.length()) });
      return {
        onHold: () => props.select(cueKey(cue)),
        onMove: (dx) => {
          setDrags(true);
          setHeld(of === props.cues() ? to(dx) : undefined);
        },
        onDrop: (dx) => {
          setDrags(false);
          // other cues came during the drag
          if (of === props.cues()) void put(was, to(dx));
        },
        onCancel: () => {
          setDrags(false);
          setHeld(undefined);
        },
      };
    },
    change: async (command) => {
      if (waits) return;
      waits = "answer";
      const done = await ask(props, command);
      if (waits) waits = done ? "cues" : undefined;
    },
    pin: (cue, on) => {
      if (!waits) void ask(props, { EditSongCues: { edit: { Pin: { cue, on } } } });
    },
    nudge: (cue, was, by) => {
      const bars = props.bars();
      void put(was, { cue, ...cueMoved(was, "all", by * (bars?.every ?? 1000), snapOf(bars, false), props.length()) });
    },
    drags,
  };
}

/**
 * The buttons of the tool line of the Timeline that make cues (SONG-CUES): the engine puts each one at the bar nearest to the Playhead.
 * Add a cue, key A, is a tool: while it is on, a press on a cue stack in Execute selects it, and the second press on the button adds a cue for each selected cue stack. Escape ends it.
 * Record as cue, Shift and key R, makes a cue of the values of the programmer.
 */
export function NewCues(props: { engine: Engine; hand: CueHand; mode: Signal<Mode | undefined>; keys: () => boolean }) {
  const adding = () => {
    const mode = props.mode[0]();
    return mode?.tool === "cue" ? mode : undefined;
  };
  const end = () => {
    if (adding()) props.mode[1](undefined);
  };
  // the cue stacks in Execute are for the Timeline only while the operator sees it
  createEffect(() => {
    if (!props.keys()) end();
  });
  onCleanup(end);
  function add() {
    const tool = adding();
    if (!tool) return props.mode[1]({ tool: "cue", stacks: [] });
    end();
    if (tool.stacks.length > 0) props.hand.change({ EditSongCues: { edit: { Add: { stacks: runsOfPlaces(tool.stacks) } } } });
  }
  const record = () => props.hand.change("RecordSongCue");

  const key = (event: KeyboardEvent) => {
    if (event.ctrlKey || event.metaKey || event.altKey || event.repeat || isTyping(event.target) || !props.keys()) return;
    const run = event.key === "Escape" ? adding() && end : { a: event.shiftKey ? undefined : add, r: event.shiftKey ? record : undefined }[event.key.toLowerCase()];
    if (!run || !props.engine.ready()) return;
    event.preventDefault();
    // Escape ends only the tool: the selection of the Timeline stays
    event.stopImmediatePropagation();
    run();
  };
  // On the way up: the 3D picture stops the keys that it uses. The Timeline makes these buttons before those of the selected phase or action, so this listener comes first.
  onMount(() => window.addEventListener("keydown", key));
  onCleanup(() => window.removeEventListener("keydown", key));

  return (
    <>
      <Button kind="toggle" label="Add a cue" sub="Key A" state={adding() ? "on" : "off"} onPress={add} />
      <Button label="Record as cue" sub="Shift and key R" onPress={record} />
    </>
  );
}

/** The first buttons of the tool line while the cue `cue` at `place` is selected: Pin, Copy to the next phase and Delete cue. The keys [ and ] move the cue by 1 bar. */
export function CueTools(props: { engine: Engine; hand: CueHand; cue: Cues[number]; place: Placed; keys: () => boolean }) {
  const pin = () => props.hand.pin(props.cue.cue, !props.cue.pinned);
  const copy = () => props.hand.change({ EditSongCues: { edit: { Copy: { cue: props.cue.cue } } } });
  const remove = () => props.hand.change({ EditSongCues: { edit: { Delete: { cue: props.cue.cue } } } });
  const nudge = (by: number) => () => props.hand.nudge(props.cue.cue, props.place, by);

  const key = (event: KeyboardEvent) => {
    if (event.repeat || isTyping(event.target) || !props.keys()) return;
    const pressed = event.key.toLowerCase();
    // Some keyboards make [ and ] with Alt.
    const run = { "[": nudge(-1), "]": nudge(1) }[pressed];
    const modified = event.altKey || event.shiftKey || ((event.ctrlKey || event.metaKey) && pressed !== "d");
    if (!run && modified) return;
    const tool = run ?? { k: pin, d: copy, backspace: remove, delete: remove }[pressed];
    if (!tool || !props.engine.ready()) return;
    event.preventDefault();
    tool();
  };
  onMount(() => window.addEventListener("keydown", key));
  onCleanup(() => window.removeEventListener("keydown", key));

  // The line can be at its labels: the buttons of a cue that gets selected come into view.
  let first: HTMLButtonElement | undefined;
  createEffect(on(createMemo(() => props.cue.cue), () => first?.scrollIntoView({ block: "nearest", inline: "nearest" })));

  return (
    <>
      <Button ref={(button) => (first = button)} kind="toggle" label="Pin" sub="Key K" state={props.cue.pinned ? "on" : "off"} onPress={pin} />
      <Button label="Copy to the next phase" sub="Key D" onPress={copy} />
      <Button label="Delete cue" sub="Key Backspace" onPress={remove} />
    </>
  );
}
