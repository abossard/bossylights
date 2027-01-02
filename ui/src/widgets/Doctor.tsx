import { createMemo, For, Show } from "solid-js";
import { createEngineDesk, type RigError } from "../fabric/engine";
import { useFabric, useInside } from "../fabric/store";
import { View } from "../fabric/View";
import { measureText } from "../incidents";
import { Button, Facts, Notice } from "../kit/index";

const POWER = { enough: "fast enough", slow: "too slow", busy: "busy with other programs" } as const;

/** If the computer is fast enough for the show: the part of each engine frame that the engine uses. */
export function LoadLine() {
  const { part } = useFabric();
  const { frameLoad, power } = part(createEngineDesk);
  return (
    <Show when={typeof frameLoad() === "number"}>
      <div class="e-load" data-slow={power() === "enough" ? undefined : ""}>
        <Facts of={[[["Computer", POWER[power()]], ["Engine load", measureText("load", frameLoad()!)]]]} />
        <meter min="0" max="100" value={frameLoad()!} aria-label="Load of an engine frame" />
      </div>
    </Show>
  );
}

/** Each error with its facts and 1 button, which shows the place or repairs it. `here`: Engine details shows it, so an error of the map needs no button. */
export function Errors(props: { of: readonly RigError[]; here?: boolean; onPress?: () => void }) {
  return (
    <ul class="e-errors">
      <For each={props.of.map(({ key }) => key)}>
        {(key) => {
          const error = () => props.of.find((each) => each.key === key);
          const lamp = createMemo(() => error()?.lamp);
          return (
            <Show when={error()}>
              {(now) => (
                <li data-lamp={lamp()}>
                  <Notice thing={now().thing} wrong={now().wrong} facts={now().facts} rows={now().rows}>
                    <Show when={!(props.here && now().inMap)}><Button label={now().button} onPress={() => { const { press } = now(); props.onPress?.(); press(); }} /></Show>
                  </Notice>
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
  const { part, goTo } = useFabric();
  const { errors, last, rig } = part(createEngineDesk);
  return (
    <View name="Doctor" reading={errors().length > 0 ? `${errors().length} ${errors().length === 1 ? "error" : "errors"}` : ""}>
      <Show when={errors().length > 0} fallback={<div class="e-well" data-lamp={rig().lamp}><b>{rig().says}</b><Show when={rig().lamp === "plain"}><Button label="Open I/O" onPress={() => { edit.close(); goTo("connections"); }} /></Show></div>}>
        <Errors of={errors()} onPress={edit.close} />
      </Show>
      <Show when={last()?.total}>{(total) => <div class="e-last"><Facts of={[[["Press to DMX output", `${total().toFixed(1)} ms`]]]} /></div>}</Show>
      <LoadLine />
    </View>
  );
}
