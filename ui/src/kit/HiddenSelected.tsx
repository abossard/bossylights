import { createMemo, Show } from "solid-js";
import { Button } from "./Button.tsx";

const SELECTED = '[aria-selected="true"], .w-song[aria-pressed="true"], .x-tile[data-on]';

export function HiddenSelected<Id>(props: { search: string; selected: readonly Id[]; shows: (id: Id) => boolean; onClear: () => void }) {
  const hidden = createMemo(() => (props.search.trim() === "" ? 0 : props.selected.filter((id) => !props.shows(id)).length));
  let row!: HTMLDivElement;
  const press = () => {
    const widget = row.closest("[data-widget]");
    props.onClear();
    widget?.querySelector(SELECTED)?.scrollIntoView({ block: "nearest" });
  };
  return (
    <Show when={hidden() > 0}>
      <div class="k-hidden" ref={row}><Button label={`${hidden()} selected, hidden`} onPress={press} /></div>
    </Show>
  );
}
