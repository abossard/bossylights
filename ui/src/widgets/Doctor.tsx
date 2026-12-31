import { For, Show } from "solid-js";
import { createEngineDesk, type Fault } from "../fabric/engine";
import { useFabric, useInside } from "../fabric/store";
import { View } from "../fabric/View";
import { measureText } from "../incidents";
import { Button } from "../kit/index";

/** Above this load, in percent of an engine frame, the computer is too slow. The incident "High load" of the engine has the same limit. */
const TOO_SLOW = 70;

/** If the computer is fast enough for the show: the part of each engine frame that the engine uses. */
export function LoadLine() {
  const { part } = useFabric();
  const { frameLoad } = part(createEngineDesk);
  const slow = () => (frameLoad() ?? 0) > TOO_SLOW;
  return (
    <Show when={typeof frameLoad() === "number"}>
      <p class="e-load" data-slow={slow() ? "" : undefined}>
        <b>{slow() ? "This computer is too slow" : "This computer has enough power"}</b>
        <meter min="0" max="100" value={frameLoad()!} aria-label="Load of an engine frame" />
        <small>The engine uses {measureText("load", frameLoad()!)} of each frame.</small>
      </p>
    </Show>
  );
}

/** Each fault with its reason and 1 button, which shows the place or repairs it. `here`: Engine details shows it, so a fault of the map needs no button. */
export function Faults(props: { of: readonly Fault[]; here?: boolean; onPress?: () => void }) {
  return (
    <ul class="e-faults">
      <For each={props.of.map(({ key }) => key)}>
        {(key) => {
          const fault = () => props.of.find((each) => each.key === key);
          return (
            <Show when={fault()}>
              {(now) => (
                <li data-lamp={now().lamp}>
                  <b>{now().name}</b>
                  <p>{now().why}</p>
                  <Show when={!(props.here && now().inMap)}><Button label={now().button} onPress={() => { const { press } = now(); props.onPress?.(); press(); }} /></Show>
                </li>
              )}
            </Show>
          );
        }}
      </For>
    </ul>
  );
}

/** What is wrong with the rig, why, and what it does to the light. With no fault it is 1 line. */
export function Doctor() {
  const { edit } = useInside();
  const { part } = useFabric();
  const { faults, last, rig } = part(createEngineDesk);
  return (
    <View name="Doctor" reading={faults().length > 0 ? `${faults().length} ${faults().length === 1 ? "fault" : "faults"}` : ""}>
      <Show when={faults().length > 0} fallback={<p class="e-well" data-lamp={rig().lamp}><b>{rig().says}</b> {rig().lamp === "ok" ? "Each output in use works." : rig().lamp === "danger" ? "The window is not connected to the engine." : "Connect an output in I/O to send DMX."}</p>}>
        <Faults of={faults()} onPress={edit.close} />
      </Show>
      <Show when={last()?.total}>{(total) => <p class="e-line">The last press reached the DMX output in <b>{total().toFixed(1)} ms</b>.</p>}</Show>
      <LoadLine />
    </View>
  );
}
