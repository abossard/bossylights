import { onMount, Show, type JSX } from "solid-js";

/** Parts under each other. With a `label` they are a region with that name, or with `group` a group. A `title` shows over them, and it is their label when they have no other one. A `tall` stack needs more height than one row: a strip does not show it. A button in it is as wide as the stack. A stack that `opens` comes with a press on another control, so its slot scrolls to it. */
export function Stack(props: { title?: string; label?: string; group?: boolean; tall?: boolean; opens?: boolean; children: JSX.Element }) {
  let stack: HTMLElement | undefined;
  onMount(() => props.opens && stack?.scrollIntoView({ block: "nearest" }));
  return (
    <section ref={(element) => (stack = element)} class="k-stack" role={props.group ? "group" : undefined} aria-label={props.label ?? props.title} data-tall={props.tall ? "" : undefined}>
      <Show when={props.title}>{(title) => <h3 class="k-stack-title">{title()}</h3>}</Show>
      {props.children}
    </section>
  );
}

/** One sentence: a hint, or what to press when there is nothing to show. `colour` is for a fault, for what the desk stored, and for what the programmer holds. With a `role` a screen reader hears each new text. While `shows` is false the note keeps its place and does not show, so it moves nothing when it comes. */
export function Note(props: { colour?: "danger" | "ok" | "manual"; role?: "alert" | "status"; id?: string; shows?: boolean; children: JSX.Element }) {
  return (
    <p class="k-note" classList={{ "is-hidden": props.shows === false }} data-colour={props.colour ?? "mute"} role={props.role} id={props.id}>
      {props.children}
    </p>
  );
}
