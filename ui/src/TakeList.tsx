import { createEffect, For, Index, on, onMount, Show } from "solid-js";
import type { Phase } from "./Phases";
import { type BeatGrid, exactTime, startBeat } from "./song-time";
import { didText, type Names, placesBetween, type Shown, thingName } from "./take";
import type { TakeHand } from "./TakeEdit";
import { List, Note } from "./kit/index";

/** The most actions that the list shows. */
const MOST = 200;

/** The list Actions (RECORD-LIVE): what the operator did, in the order of the song. Bar . Beat and the phase come from the song as it is now. The actions of the pass that runs have the colour of the programmer. A press on an action selects it, and Shift with a press selects the actions up to it. */
export function TakeList(props: { actions: Shown[]; added: Shown | undefined; hand: TakeHand; grid: BeatGrid | undefined; phases: Phase[]; names: Names }) {
  const select = (place: number | undefined, shift: boolean) => {
    if (place !== undefined) props.hand.select(shift ? placesBetween(props.actions, [...props.hand.places(), place]) : [place]);
  };
  const picked = ({ place }: Shown) => place !== undefined && props.hand.places().includes(place);
  const textsOf = ({ at, thing, did }: Shown) => [exactTime(at), props.grid && startBeat(props.grid, at), phaseAt(at), thingName(thing, "All", props.names), didText(did)];
  const phaseAt = (at: number) => props.phases.find(({ start, end }) => start <= at && at < end)?.label;
  // The rows above can take all the room of a small window.
  const show = (list: HTMLDivElement) => onMount(() => list.scrollIntoView({ block: "nearest" }));
  const more = () => props.actions.length - MOST;
  const items: HTMLLIElement[] = [];
  createEffect(on(() => props.added, (added) => added && items[props.actions.indexOf(added)]?.scrollIntoView({ block: "nearest" }), { defer: true }));
  return (
    <div class="timeline-actions" data-tall="" ref={show}>
      <div class="label" aria-hidden="true">
        <For each={["Time", "Bar . Beat", "Phase", "Name", "Action"]}>{(name) => <span>{name}</span>}</For>
      </div>
      <List label="Actions" empty="No actions">
        {/* A row stays while its action changes, so a press that is down on it still selects it. */}
        <Index each={props.actions.slice(0, MOST)}>
          {(action, at) => (
            // the spaces are for a screen reader and for a copy of the text
            <li ref={(item) => (items[at] = item)} data-fresh={action().fresh || undefined} aria-current={picked(action()) ? "true" : undefined} onClick={(event) => select(action().place, event.shiftKey)}>
              <Index each={textsOf(action())}>{(text, at) => <span>{at > 0 ? " " : ""}{text()}</span>}</Index>
            </li>
          )}
        </Index>
      </List>
      <Show when={more() > 0}>
        <Note>{`${more()} more ${more() === 1 ? "action" : "actions"}.`}</Note>
      </Show>
    </div>
  );
}
