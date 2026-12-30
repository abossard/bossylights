import { For, Show } from "solid-js";
import { Press } from "./Press";
import { Said } from "./Said";
import { useInside } from "./store";
import type { ActionRow } from "./tables";
import { WORD_OF } from "./things";

/** The line of actions: what they work on, what the window says, and the actions of the widget in use. Each action keeps its place while it is off. */
export function Actions() {
  const { actions, edit, get, main, offOf, run, selected, showsSaid, waits } = useInside();
  showsSaid();
  /** The name of the selected thing, or how many there are, else the name of the widget. */
  const what = () => {
    const kind = actions()[0]?.on;
    const refs = kind === undefined ? [] : selected(kind);
    if (kind === undefined || refs.length === 0) return main()?.name;
    return refs.length > 1 ? `${refs.length} ${WORD_OF[kind]}s` : get(refs[0]!)?.name;
  };
  const Action = (props: { row: ActionRow }) => {
    const { row } = props;
    return (
      <div class="f-action" data-last={row.last ? "" : undefined}>
        <Press label={row.name} sub={row.key} colour={row.last ? "danger" : "plain"} on={row.does === "hold" ? waits() : undefined} off={offOf(row)} onPress={() => run(row)} />
      </div>
    );
  };
  return (
    <div class="f-actions">
      <div class="f-what">
        <b>{what()}</b>
        {/* Its own bar shows it in Edit layout. */}
        <Show when={!edit.editing()}><Said /></Show>
      </div>
      <For each={actions()}>{(row) => <Action row={row} />}</For>
    </div>
  );
}
