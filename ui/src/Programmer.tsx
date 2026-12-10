import { createSignal, For, Show } from "solid-js";
import type { Engine } from "./engine";
import type { HeldLight, Patched } from "./engine-api";
import { commandError } from "./PlaybackControls";
import { Button, Fader, offWith } from "./kit/index";
import { ENGINE_GONE } from "./kit/situations";

/** The 16-bit intensity that `SetIntensity` sends for a fader at `percent`. */
const intensityOf = (percent: number): number => Math.round((percent * 65535) / 100);

/** The intensity in percent that the programmer holds for a fixture: the value of its first light, 0 when it holds none. */
function heldPercent(lights: readonly HeldLight[], fixture: Patched): number {
  const held = lights.find((light) => light.light === fixture.first)?.intensity ?? 0;
  return Math.round((held * 100) / 65535);
}

/** The programmer: select one fixture, then set its intensity by hand. The fader shows the value that the engine holds. Release removes the value of the fixture from the programmer. */
export function Programmer(props: { engine: Engine }) {
  const [selected, setSelected] = createSignal<number>();
  const [reason, setReason] = createSignal("");
  const patch = () => props.engine.picture()?.patch ?? [];
  const fixture = () => patch().find((each) => each.fixture === selected());
  const off = () => (!props.engine.ready() ? ENGINE_GONE : fixture() === undefined ? "Select a fixture" : undefined);
  const shown = () => {
    const each = fixture();
    return each ? heldPercent(props.engine.picture()?.lights ?? [], each) : 0;
  };
  const set = async (percent: number) => {
    const each = fixture();
    if (!each) return;
    const reply = await props.engine.command({ SetIntensity: { target: { Fixture: { fixture: each.fixture } }, intensity: intensityOf(percent) } });
    setReason(commandError(reply) ?? "");
  };
  const release = async () => {
    const each = fixture();
    if (!each) return;
    const reply = await props.engine.command({ ReleaseIntensity: { target: { Fixture: { fixture: each.fixture } } } });
    setReason(commandError(reply) ?? "");
  };
  return (
    <section aria-label="Programmer" class="programmer">
      <div class="programmer-fixtures">
        <For each={patch()}>
          {(each) => (
            <Button kind="toggle" size="small" label={each.name} state={selected() === each.fixture ? "on" : "off"} onPress={() => setSelected(selected() === each.fixture ? undefined : each.fixture)} />
          )}
        </For>
      </div>
      <Fader label="Intensity" most={100} value={shown()} off={off()} onChange={(percent) => void set(percent)} />
      <Button label="Release" {...offWith(off())} onPress={() => void release()} />
      <Show when={reason()}>{(why) => <p class="refusal" role="alert">{why()}</p>}</Show>
    </section>
  );
}
