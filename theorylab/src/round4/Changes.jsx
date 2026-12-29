// The severe changes, with Accept and Reject for each one. All other changes need only Undo.
import { For, Show } from "solid-js";
import { Decide, paint, View } from "./parts.jsx";
import { grouped } from "./changes.js";
import { pending, select, set, showSelected } from "./store.js";

/** A press selects the thing in the other widgets. What he removed is not there to select. */
const GO = { Fixture: (ids) => { select(ids); showSelected(); }, Universe: (ids) => set({ usel: ids, io: "universe" }) };
const Value = (p) => <td><Show when={p.of.rgb} fallback={p.of}><i style={{ background: paint([p.of.rgb]) }} /></Show></td>;
export function Changes() {
  return (<View name="Changes" reading={pending().length ? `${grouped(pending()).length} to accept` : ""} tools={<Show when={grouped(pending()).length > 1}><Decide of={pending()} all /></Show>}>
    <ul class="b-changes"><For each={grouped(pending())} fallback={<p class="b-none">No changes to accept. This list shows only changes that can break the show, for example a new address of a fixture or a removed group that a cue uses. Undo works for all changes.</p>}>{(x) => { const go = !x.how && GO[x.kind]; return <li>
      <button type="button" class="b-change-name" disabled={!go} onClick={() => go(x.all.map((y) => y.id))}><small>{x.title}</small><b>{x.name}</b><Show when={x.used}><small>{x.used}</small></Show></button><Decide of={x.all} />
      <Show when={x.rows.length}><table><thead><tr><th /><th>Was</th><th>Now</th></tr></thead><tbody><For each={x.rows}>{([what, was, now]) => <tr><th>{what}</th><Value of={was} /><Value of={now} /></tr>}</For></tbody></table></Show>
      <Show when={x.lost}><p>Used in cues, but not available now: {x.lost}</p></Show></li>; }}</For></ul></View>);
}
