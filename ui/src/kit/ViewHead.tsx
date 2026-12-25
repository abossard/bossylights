import { Show } from "solid-js";

/** The name of a view, in a bar at the top of its pane, and a `reading` of the view at its right. Read only: it is never pressed. */
export function ViewHead(props: { name: string; reading?: string | undefined }) {
  return (
    <div class="k-view-head">
      <h2>{props.name}</h2>
      <Show when={props.reading}>{(reading) => <span>{reading()}</span>}</Show>
    </div>
  );
}
