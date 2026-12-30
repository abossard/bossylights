import { For, Show } from "solid-js";
import { Dynamic } from "solid-js/web";
import { nameOfPicked } from "./adding";
import { textOf } from "./channels";
import { Press } from "./Press";
import { Said } from "./Said";
import { useInside } from "./store";
import type { ActionRow } from "./tables";
import { WORD_OF, type Holdable } from "./things";

/** The line of actions: what they work on, what the window says, and the actions of the widget in use. Each action keeps its place while it is off. */
export function Actions() {
  const { actions, asked, edit, get, line, main, offOf, picked, planned, quantity, run, selected, showsSaid, subject, waits } = useInside();
  showsSaid();
  /** The name of the selected thing, or how many there are. */
  const chosen = (of: Holdable) => { const [first, ...more] = selected(of); return more.length > 0 ? `${more.length + 1} ${WORD_OF[of]}s` : first && get(first)?.name; };
  /** The name of the selected type or thing, else the name of the widget. */
  const what = () => {
    const of = subject();
    if (!actions().some(({ on }) => on === of)) return main()?.name;
    const now = picked();
    return (of === "Type" ? now && nameOfPicked(now) : chosen(of)) ?? main()?.name;
  };
  /** The key of an action, and what it works on when the line does not say it: the next address of Add or its type, the fixtures that get another type, and how many copies. */
  const sub = (row: ActionRow) => {
    const { does, key } = row;
    const next = planned();
    const now = picked();
    const name = now && nameOfPicked(now);
    const more = does === "add" ? (next ? textOf(next.at) : name) : does === "change type" ? (subject() === "Type" && offOf(row) === undefined ? chosen("Fixture") : undefined)
      : does === "copy" && subject() !== "Type" && Number(quantity()) > 1 ? `${quantity()} times` : asked() === does ? "Press again" : undefined;
    return more ? `${key} · ${more}` : key;
  };
  const Action = (props: { row: ActionRow }) => {
    const { row } = props;
    return (
      <div class="f-action" data-last={row.last ? "" : undefined}>
        <Press label={row.name} sub={sub(row)} colour={row.last ? "danger" : "plain"} filled={row.does === "add" ? subject() === "Type" : asked() !== undefined && asked() === row.does} on={row.does === "hold" || row.does === "copy" ? waits() === row : undefined} off={offOf(row)} onPress={() => run(row)} />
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
