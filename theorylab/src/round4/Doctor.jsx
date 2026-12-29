// What is wrong with the rig, why, and 1 button for each fault that shows the place. When nothing is wrong, it is 1 line.
import { For, Show } from "solid-js";
import { LoadLine, View } from "./parts.jsx";
import { faults, rig, set, show } from "./store.js";

export const Doctor = () => (
  <View name="Doctor" reading={faults().length > 1 ? `${faults().length} faults` : ""}><div class="b-doctor">
    <Show when={faults().length} fallback={<p class="b-well"><i data-lamp="ok" /><b>OK</b><span>{!show.fixtures.length ? "There are no fixtures yet, so nothing is wrong." : rig()[0] === "off" ? "No output is in use, so nothing is wrong." : "Each fixture gets DMX."}</span></p>}>
      <ul><For each={faults()}>{(x) => <li><i data-lamp={x.lamp} /><b>{x.name}</b><p>{x.why}</p><button type="button" class="b-small" onClick={() => { set("menu", null); x.show(); }}>{x.place}</button></li>}</For></ul></Show><LoadLine /></div></View>
);
