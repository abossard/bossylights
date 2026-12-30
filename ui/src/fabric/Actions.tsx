import { For, Show } from "solid-js";
import { Dynamic } from "solid-js/web";
import { textOf } from "./address";
import { Press } from "./Press";
import { Said } from "./Said";
import { useInside } from "./store";
import type { ActionRow } from "./tables";
import { WORD_OF } from "./things";

/** The line of actions: what they work on, what the window says, and the actions of the widget in use. Each action keeps its place while it is off. */
export function Actions() {
  const { actions, edit, get, line, main, offOf, picked, planned, run, selected, showsSaid, subject, waits } = useInside();
  showsSaid();
  /** The name of the selected type or thing, or how many there are, else the name of the widget. */
  const what = () => {
    const of = subject();
    if (!actions().some(({ on }) => on === of)) return main()?.name;
    if (of === "Type") return picked()?.type.model;
    const [first, ...more] = selected(of);
    if (!first) return main()?.name;
    return more.length > 0 ? `${more.length + 1} ${WORD_OF[of]}s` : get(first)?.name;
  };
  /** The key of an action. Add also says where the next fixture goes. */
  const sub = ({ does, key }: ActionRow) => { const next = does === "add" ? planned() : undefined; return next ? `${key} · ${textOf(next.at)}` : key; };
  const Action = (props: { row: ActionRow }) => {
    const { row } = props;
    return (
      <div class="f-action" data-last={row.last ? "" : undefined}>
        <Press label={row.name} sub={sub(row)} colour={row.last ? "danger" : "plain"} filled={row.does === "add" && subject() === "Type"} on={row.does === "hold" ? waits() === row.on : undefined} off={offOf(row)} onPress={() => run(row)} />
      </div>
    );
  };
  return (
    <div class="f-actions">
      <div class="f-what">
        <b>{what()}</b>
        {/* Its own bar shows it in Edit layout. */}
        <Show when={!edit.editing()}><Said hint={waits() && "Press a channel on the DMX map, or type its address"} /></Show>
      </div>
      <For each={line()}>{(row) => ("field" in row ? <Dynamic component={row.field} /> : <Action row={row} />)}</For>
    </div>
  );
}
