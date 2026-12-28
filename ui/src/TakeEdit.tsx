import { type Accessor, createEffect, createMemo, createSignal, For, on, onCleanup, onMount, Show, type Signal } from "solid-js";
import type { Engine } from "./engine";
import type { Mode } from "./Execute";
import { Button, type DragEnds, named, Picker } from "./kit/index";
import { isTyping } from "./PlaybackControls";
import { commandError } from "./refusals";
import { type BeatGrid, exactTime, startBeat } from "./song-time";
import { didText, edited, endOf, lineOf, type Names, percentText, runsOfPlaces, type Shown, snapEdit, type Take, type TakeEdit, thingName } from "./take";

/** What the operator selected in the take `of`: the actions at `places` of `take`, and a point of the line of the only one. `take` is `of` with the edit that the hand makes, up to the take that the engine then gives. */
interface Hand {
  of: Take;
  take: Take;
  places: number[];
  point?: number;
}

/** The selected actions of a take and the edits of them (RECORD-LIVE). */
export interface TakeHand {
  /** The take that the song plays, as the hand has it. */
  take: Accessor<Take | undefined>;
  places: Accessor<number[]>;
  point: Accessor<number | undefined>;
  select: (places: number[], point?: number) => void;
  end: () => void;
  /** A drag of the actions at `places`, or of the point `point` of the only one: `edit` gives the edit for the way of the hand in px. The end of the drag is 1 command. */
  drag: (places: number[], point: number | undefined, edit: (take: Take, dx: number, dy: number) => TakeEdit | undefined) => Pick<DragEnds, "onMove" | "onDrop" | "onCancel">;
  /** Makes the edit `edit`, and then the point `point` is selected. */
  send: (edit: TakeEdit | undefined, point: number | undefined) => void;
  /** Whether a drag runs. */
  drags: Accessor<boolean>;
}

/** `hand` with the edit `edit` of its take: the same actions stay selected, and the point `point`. */
function handAfter(hand: Hand, edit: TakeEdit | undefined, point: number | undefined): Hand {
  if (!edit) return { ...hand, point };
  const { take, was } = edited(hand.take, edit);
  return { of: hand.of, take, places: was.flatMap((place, at) => (hand.places.includes(place) ? at : [])), point };
}

const sameActions = (a: Take, b: Take): boolean => JSON.stringify(a.actions) === JSON.stringify(b.actions);

/** The hand on the take `take` with the number `number`. `say` shows why the engine refused the last edit, and an empty text ends it. */
export function takeHand(props: { engine: Engine; take: Accessor<Take | undefined>; number: Accessor<number | undefined>; say: (reason: string) => void }): TakeHand {
  const [hand, setHand] = createSignal<Hand>();
  const [drags, setDrags] = createSignal(false);
  /** The hand, while the engine has the take that it is for. */
  const now = () => {
    const held = hand();
    return held?.of === props.take() ? held : undefined;
  };
  // the engine gives the edited take, or the take changed in another way: then nothing is selected
  createEffect(on(props.take, (take) => setHand((held) => (held && take && sameActions(held.take, take) ? { ...held, of: take, take } : undefined)), { defer: true }));

  const base = (places: number[], point?: number): Hand | undefined => {
    const of = props.take();
    return of && { of, take: now()?.take ?? of, places, point };
  };
  const send = async (from: Hand, edit: TakeEdit | undefined, point: number | undefined) => {
    const [take, next] = [props.number(), handAfter(from, edit, point)];
    setHand(next);
    if (!edit || take === undefined) return;
    const error = commandError(await props.engine.command({ EditTake: { take, edit } }), "song");
    if (error !== undefined) setHand((held) => (held === next ? from : held));
    props.say(error ?? "");
  };
  return {
    take: () => now()?.take ?? props.take(),
    places: () => now()?.places ?? [],
    point: () => now()?.point,
    select: (places, point) => setHand(base(places, point)),
    end: () => setHand(undefined),
    drag: (places, point, edit) => {
      const from = base(places, point);
      if (!from) return {};
      return {
        onMove: (dx, dy) => {
          setDrags(true);
          setHand(handAfter(from, edit(from.take, dx, dy), point));
        },
        onDrop: (dx, dy) => {
          setDrags(false);
          // another edit came during the drag
          if (from.of === props.take()) void send(from, edit(from.take, dx, dy), point);
        },
        onCancel: () => {
          setDrags(false);
          setHand(from);
        },
      };
    },
    send: (edit, point) => {
      const from = now();
      if (from) void send(from, edit, point);
    },
    drags,
  };
}

/** What the panel says about the selected actions of a take, and about the selected point. */
export function TakeFacts(props: { hand: TakeHand; actions: Shown[]; grid: BeatGrid | undefined; names: Names }) {
  const facts = (): [string, string][] => {
    const [first] = props.actions;
    const beat = props.grid && startBeat(props.grid, first.at);
    const end = Math.max(...props.actions.map(endOf));
    const only = props.actions.length === 1 ? first : undefined;
    const line = only && typeof only.did === "object" && "Line" in only.did ? lineOf(only) : undefined;
    const point = line?.[props.hand.point() ?? -1];
    return [
      ...(only ? [["Action", didText(only.did)] as [string, string]] : []),
      ["Time", exactTime(first.at)],
      ...(beat ? [["Bar . Beat", beat] as [string, string]] : []),
      ...(end > first.at ? [["Length", `${((end - first.at) / 1000).toFixed(2)} s`] as [string, string]] : []),
      ...(line ? [(point ? ["Point", `${exactTime(first.at + point[0])}, ${percentText(point[1])}`] : ["Points", `${line.length}. Drag a point, or press 2 times on the line for a new one`]) as [string, string]] : []),
    ];
  };
  return (
    <>
      <strong>{props.actions.length === 1 ? thingName(props.actions[0].thing, "Release all", props.names) : `${props.actions.length} actions`}</strong>
      <For each={facts()}>
        {([name, value]) => (
          <span>
            <small class="label">{name}</small> {value}
          </span>
        )}
      </For>
    </>
  );
}

interface ToolProps {
  engine: Engine;
  hand: TakeHand;
  /** The number of the take that the song plays. */
  number: number | undefined;
  grid: BeatGrid | undefined;
  /** The length of the song in ms. */
  length: number;
  names: Names;
  /** The tool of Execute that is on: Give another cue stack is one. */
  mode: Signal<Mode | undefined>;
  /** Whether the keys are for the Timeline. */
  keys: () => boolean;
}

/**
 * The buttons of the tool line while an action of the take is selected (RECORD-LIVE): Snap, Delete action, and Give another cue stack for a cue stack that is not in the show. Escape ends the selection.
 * While a point of a line is selected, Backspace deletes this point.
 */
export function TakeTools(props: ToolProps) {
  function snap() {
    const take = props.hand.take();
    if (take && props.grid) props.hand.send(snapEdit(take, props.hand.places(), props.grid, props.length), props.hand.point());
  }
  function remove() {
    const [places, point] = [props.hand.places(), props.hand.point()];
    // the first point of a line stays
    if (point === 0) return;
    props.hand.send(point === undefined ? { Delete: { actions: runsOfPlaces(places) } } : { RemovePoint: { action: places[0], point } }, undefined);
  }

  /** The place in the take of the thing of the selected action, when it is a cue stack that is not in the show. */
  const gone = createMemo(() => {
    const take = props.hand.take();
    const place = take?.actions[props.hand.places()[0]]?.thing;
    const thing = place === undefined ? undefined : take?.things[place];
    return typeof thing === "object" && "Stack" in thing && thing.Stack.stack === undefined ? place : undefined;
  });
  const giving = () => props.mode[0]()?.tool === "take";
  const endGiving = () => {
    if (giving()) props.mode[1](undefined);
  };
  // the cue stack in Execute is for the selected action, and only while the operator sees it
  createEffect(on(gone, endGiving, { defer: true }));
  createEffect(() => {
    if (!props.keys()) endGiving();
  });
  onCleanup(endGiving);
  function give() {
    const [take, thing] = [props.number, gone()];
    if (giving()) return endGiving();
    if (take !== undefined && thing !== undefined) props.mode[1]({ tool: "take", take, thing });
  }
  const goneName = () => {
    const thing = props.hand.take()?.things[gone() ?? -1];
    return thing && thingName(thing, "", props.names);
  };

  const key = (event: KeyboardEvent) => {
    const modified = event.ctrlKey || event.metaKey || event.altKey || event.shiftKey;
    if (modified || event.repeat || isTyping(event.target) || !props.keys()) return;
    if (event.key === "Escape") return giving() ? endGiving() : props.hand.end();
    const run = { s: snap, backspace: remove, delete: remove }[event.key.toLowerCase()];
    if (!run || !props.engine.ready()) return;
    event.preventDefault();
    run();
  };
  onMount(() => window.addEventListener("keydown", key));
  onCleanup(() => window.removeEventListener("keydown", key));

  return (
    <>
      <Button label="Snap" sub="Key S" onPress={snap} />
      <Button label="Delete action" sub="Key Backspace" onPress={remove} />
      <Show when={gone() !== undefined}>
        <Button kind="toggle" label="Give another cue stack" state={giving() ? "on" : "off"} onPress={give} />
      </Show>
      <Show when={giving()}>
        <span role="status">{`${goneName()}. Press a cue stack in Execute.`}</span>
      </Show>
    </>
  );
}

const NO_TAKE = "No take";

/** A take of the open song in a choice. */
type NamedTake = { take: number; name: string; plays: boolean };

/** The choice Take: the take of the open song that the song plays, or none (RECORD-LIVE). */
function TakeChoice(props: { engine: Engine; takes: NamedTake[]; say: (reason: string) => void }) {
  async function choose(name: string) {
    const take = props.takes.find((each) => each.name === name)?.take ?? null;
    props.say(commandError(await props.engine.command({ ChooseTake: { take } }), "song") ?? "");
  }
  return <Picker kind="segments" label="Take" options={named([NO_TAKE, ...props.takes.map(({ name }) => name)])} picked={props.takes.find(({ plays }) => plays)?.name ?? NO_TAKE} onPick={(name) => void choose(name)} />;
}

/** The choice Compare: the rows show another take of the song as quiet traces. The song does not play it. */
function CompareChoice(props: { takes: NamedTake[]; compared: number | undefined; compare: (take: number | undefined) => void }) {
  const others = () => props.takes.filter(({ plays }) => !plays);
  const numberOf = (name: string) => others().find((each) => each.name === name)?.take;
  return <Picker kind="segments" label="Compare" options={named([NO_TAKE, ...others().map(({ name }) => name)])} picked={others().find(({ take }) => take === props.compared)?.name ?? NO_TAKE} onPick={(name) => props.compare(numberOf(name))} />;
}

/** The line over the rows of the take: Take while the song has a take, and Compare from 2 takes. Each has its half of the line. A new take makes them longer, and here it moves no button of the tool line. */
export function TakeChoices(props: Parameters<typeof TakeChoice>[0] & Parameters<typeof CompareChoice>[0]) {
  return (
    <Show when={props.takes.length > 0}>
      <div class="timeline-takes">
        <TakeChoice engine={props.engine} takes={props.takes} say={props.say} />
        <Show when={props.takes.length > 1}>
          <CompareChoice takes={props.takes} compared={props.compared} compare={props.compare} />
        </Show>
      </div>
    </Show>
  );
}
