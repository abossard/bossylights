import { Show, type JSX } from "solid-js";

/** An empty widget: its buttons and at most some words. */
export function Empty(props: { words?: string | false | undefined; children?: JSX.Element }) {
  return (
    <div class="k-empty">
      {props.children}
      <Show when={props.words}><p>{props.words}</p></Show>
    </div>
  );
}
