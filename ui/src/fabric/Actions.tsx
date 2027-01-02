import { createEffect, For, Show } from "solid-js";
import { Dynamic } from "solid-js/web";
import { CONFIRM } from "../kit/index";
import { nameOfPicked } from "./adding";
import { textOf } from "./channels";
import { keyOf } from "./keys";
import { Press } from "./Press";
import { Said } from "./Said";
import { useInside } from "./store";
import type { ActionRow } from "./tables";
import { type Holdable } from "./things";

const hintOf = (row: ActionRow | undefined) => (row && "hint" in row ? row.hint : undefined);

/** The line of actions: what they work on, what the window says, and the actions of the widget in use. Each action keeps its place while it is off. */
export function Actions() {
  const inside = useInside();
  const { actions, address, asked, edit, leading, line, main, named, newAddress, offOf, picked, planned, quantity, run, selected, showsSaid, subject, waits, works } = inside;
  showsSaid();
  /** The names of the selected things, or how many there are. */
  const chosen = (of: Holdable) => { const refs = selected(of); return refs.length > 0 ? named(refs) : undefined; };
  /** The name of the selected type or thing, else the name of the widget. */
  const what = () => {
    const of = subject();
    const now = picked();
    const own = !actions().some(({ on }) => on === of) ? undefined : of === "Type" ? now && nameOfPicked(now) : chosen(of);
    return own ?? main()?.what?.(inside) ?? main()?.name;
  };
  /** Where the press of this action puts things, from the address that he typed. */
  const goes = (row: ActionRow) => {
    if (row.does === "add") return newAddress.typed() === undefined ? undefined : planned();
    const now = waits() === row ? address.room() : undefined;
    return now && "at" in now ? now : undefined;
  };
  const label = (row: ActionRow) => { const to = goes(row); return to ? `${row.name} ${row.on === "Type" ? "at" : "to"} ${textOf(to.at)}` : row.name; };
  const actsOn = (row: ActionRow) => (offOf(row) === undefined ? row.acts?.(inside) : undefined);
  const keyOff = (row: ActionRow) => !works(keyOf(row, leading()), row);
  /** The key of an action, and what it works on when the line does not say it: the next address of Add or its type, the fixtures that get another type, and how many copies. */
  const sub = (row: ActionRow) => {
    const { does } = row;
    const acts = actsOn(row);
    const key = [acts && keyOff(row) ? "" : keyOf(row, leading()), acts].filter(Boolean).join(" · ");
    if (row.on === "own") { const more = row.sub?.(inside); return more ? `${key} · ${more}` : key; }
    const to = goes(row);
    if (to?.instead !== undefined) return `${key} · ${to.instead}`;
    const next = planned();
    const now = picked();
    const name = now && nameOfPicked(now);
    const more = does === "add" ? (to ? undefined : next ? textOf(next.at) : name) : does === "change type" ? (subject() === "Type" && offOf(row) === undefined ? chosen("Fixture") : undefined)
      : does === "copy" && subject() !== "Type" && Number(quantity()) > 1 ? `${quantity()} times`
      : typeof does === "object" && "sub" in does ? does.sub?.(selected("Fixture"), inside) : undefined;
    return more ? `${key} · ${more}` : key;
  };
  /** What the operator does next while an action waits. */
  const hint = () => {
    const row = waits();
    if (row) return hintOf(row) ?? "Click a channel on the DMX map, or type its address";
    const warns = () => [...new Set(actions().flatMap((each) => (each.on === "own" ? each.warns?.(inside) ?? [] : [])))].join(" · ") || undefined;
    return hintOf(actions().find((each) => each.on === "own" && each.isOn?.(inside))) ?? warns();
  };
  const Action = (props: { row: ActionRow }) => {
    const { row } = props;
    let box!: HTMLDivElement;
    const isAsked = () => asked() !== undefined && (asked() === row.does || asked() === row);
    // Return then does it.
    createEffect(() => { if (isAsked()) box.querySelector("button")?.focus(); });
    return (
      <div ref={(element) => { box = element; }} class="f-action" data-line={row.line} data-action={row.name} data-last={row.last ? "" : undefined} style={{ "--wide": row.wide }}>
        <Press label={isAsked() ? CONFIRM : row.on === "own" ? row.called?.(inside) ?? row.name : label(row)} sub={sub(row)} keyOff={keyOff(row) && !actsOn(row)} title={row.on === "own" ? row.tip?.(inside) : undefined} colour={row.last ? "danger" : row.on === "own" ? row.colour ?? "plain" : "plain"} filled={row.does === "add" ? subject() === "Type" : isAsked() || (row.on === "own" && row.isMain?.(inside) === true)} on={row.does === "hold" || row.does === "copy" ? waits() === row : row.on === "own" ? (row.isMain ? row.isOn?.(inside) || undefined : row.isOn?.(inside)) : undefined} off={offOf(row)} onPress={() => run(row)} />
      </div>
    );
  };
  return (
    <div class="f-actions">
      <div class="f-what">
        <b data-long={(what() ?? "").length > 20 ? "" : undefined}>{what()}</b>
        {/* Its own bar shows it in Edit layout. */}
        <Show when={!edit.editing()}><Said hint={hint()} /></Show>
      </div>
      <For each={line().filter((row) => !("keyOnly" in row))}>{(row) => ("field" in row ? <Dynamic component={row.field} /> : <Action row={row} />)}</For>
    </div>
  );
}
