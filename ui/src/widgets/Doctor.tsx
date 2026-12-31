import { For, Show } from "solid-js";
import { createEngineDesk, type RigError } from "../fabric/engine";
import { useFabric, useInside } from "../fabric/store";
import { View } from "../fabric/View";
import { measureText } from "../incidents";
import { Button } from "../kit/index";

const POWER = { enough: "This computer has enough power", slow: "This computer is too slow", busy: "Other programs use this computer" } as const;

/** If the computer is fast enough for the show: the part of each engine frame that the engine uses. */
export function LoadLine() {
  const { part } = useFabric();
  const { frameLoad, power } = part(createEngineDesk);
  return (
    <Show when={typeof frameLoad() === "number"}>
      <p class="e-load" data-slow={power() === "enough" ? undefined : ""}>
        <b>{POWER[power()]}</b>
        <meter min="0" max="100" value={frameLoad()!} aria-label="Load of an engine frame" />
        <small>The engine uses {measureText("load", frameLoad()!)} of each frame.</small>
      </p>
    </Show>
  );
}

/** Each error with its reason and 1 button, which shows the place or repairs it. `here`: Engine details shows it, so an error of the map needs no button. */
export function Errors(props: { of: readonly RigError[]; here?: boolean; onPress?: () => void }) {
  return (
    <ul class="e-errors">
      <For each={props.of.map(({ key }) => key)}>
        {(key) => {
          const error = () => props.of.find((each) => each.key === key);
          return (
            <Show when={error()}>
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

/** What is wrong with the rig, why, and what it does to the light. With no error it is 1 line. */
export function Doctor() {
  const { edit } = useInside();
  const { part } = useFabric();
  const { errors, last, rig } = part(createEngineDesk);
  return (
    <View name="Doctor" reading={errors().length > 0 ? `${errors().length} ${errors().length === 1 ? "error" : "errors"}` : ""}>
      <Show when={errors().length > 0} fallback={<p class="e-well" data-lamp={rig().lamp}><b>{rig().says}</b> {rig().lamp === "ok" ? "Each output in use works." : rig().lamp === "danger" ? "The window is not connected to the engine." : "Connect an output in I/O to send DMX."}</p>}>
        <Errors of={errors()} onPress={edit.close} />
      </Show>
      <Show when={last()?.total}>{(total) => <p class="e-line">The last press reached the DMX output in <b>{total().toFixed(1)} ms</b>.</p>}</Show>
      <LoadLine />
    </View>
  );
}
