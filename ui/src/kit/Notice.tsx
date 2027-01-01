import { Show, type JSX } from "solid-js";
import { type Fact, Facts } from "./Facts.tsx";

/** An error or a notice: the thing, what is wrong with it, its facts, and the button that corrects it, each as its own part. `rows`: several things with the same facts, 1 row for each. */
export function Notice(props: { thing: string; wrong: string; facts?: readonly Fact[]; rows?: readonly (readonly Fact[])[]; children?: JSX.Element }) {
  return (
    <div class="k-notice">
      <p><b>{props.thing}</b> <span>{props.wrong}</span></p>
      <Show when={props.facts?.length}><Facts of={[props.facts!]} /></Show>
      <Show when={props.rows?.length}><Facts of={props.rows!} /></Show>
      <div class="k-notice-do">{props.children}</div>
    </div>
  );
}
