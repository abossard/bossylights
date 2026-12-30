import { For, Show } from "solid-js";
import type { Row } from "../fabric/waiting";

/** Each setting as it was and as it is now. */
export function WasNow(props: { rows: readonly Row[] }) {
  const Value = (value: { text: string; colour: boolean }) => <td><Show when={value.colour} fallback={value.text}><i style={{ background: value.text }} /></Show></td>;
  return (
    <table class="w-was-now">
      <thead><tr><th /><th>Was</th><th>Now</th></tr></thead>
      <tbody>
        <For each={props.rows}>{(row) => <tr><th>{row.what}</th><Value text={row.was} colour={row.colours === true} /><Value text={row.now} colour={row.colours === true} /></tr>}</For>
      </tbody>
    </table>
  );
}
