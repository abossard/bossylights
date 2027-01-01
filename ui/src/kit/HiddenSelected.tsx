import { createMemo, Show } from "solid-js";
import { Button } from "./Button.tsx";

const SELECTED = '[aria-selected="true"], .w-song[aria-pressed="true"], .x-tile[data-on]';

export function HiddenSelected<Id>(props: { search: string; selected: readonly Id[]; shows: (id: Id) => boolean; onClear: () => void }) {
  const hidden = createMemo(() => (props.search.trim() === "" ? 0 : props.selected.filter((id) => !props.shows(id)).length));
  let row!: HTMLDivElement;
  const press = () => {
    const [widget, place] = [row.closest("[data-widget]"), row.parentElement!];
    props.onClear();
    // A selected thing before the place of this row is not in the searched list, for example the open cue.
    const found = [...(widget?.querySelectorAll(SELECTED) ?? [])].filter((thing) => place.compareDocumentPosition(thing) & Node.DOCUMENT_POSITION_FOLLOWING);
    // The last one and then the first one: as many as fit are in view, and the first one in each case.
    for (const thing of [found.at(-1), found[0]]) thing?.scrollIntoView({ block: "nearest" });
  };
  return (
    <Show when={hidden() > 0}>
      <div class="k-hidden" ref={(element) => { row = element; }}><Button label={`${hidden()} selected, hidden`} onPress={press} /></div>
    </Show>
  );
}
