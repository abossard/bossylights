import type { JSX } from "solid-js";

/** The inside of a widget with a heading: its name, a `reading` that changes while the operator works, and the body, which scrolls. */
export function View(props: { name: string; reading: string; children: JSX.Element }) {
  return (
    <div class="f-view">
      <header class="f-head">
        <h2>{props.name}</h2>
        <span>{props.reading}</span>
      </header>
      <div class="f-body">{props.children}</div>
    </div>
  );
}
