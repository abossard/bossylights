// What is wrong with the rig, why, and 1 button for each fault that shows the place. When nothing is wrong, it is 1 line.
import { Show } from "solid-js";
import { Faults, LoadLine, View } from "./parts.jsx";
import { faults, rig, show } from "./store.js";

export const Doctor = () => (
  <View name="Doctor" reading={faults().length > 1 ? `${faults().length} faults` : ""}><div class="b-doctor">
    <Show when={faults().length} fallback={<p class="b-well"><i data-lamp="ok" /><b>OK</b><span>{!show.fixtures.length ? "There are no fixtures yet, so nothing is wrong." : rig()[0] === "off" ? "No output is in use, so nothing is wrong." : "Each fixture gets DMX."}</span></p>}>
      <Faults of={faults()} /></Show><LoadLine /></div></View>
);
