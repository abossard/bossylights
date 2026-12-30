import { createMemo, createSignal, For, Show } from "solid-js";
import { useFabric } from "../fabric/store";
import type { ControllerNow } from "../fabric/today-io";
import { Button } from "../kit/index";

const keyOf = ({ port }: ControllerNow) => `${port?.name}#${port?.id}`;

/** The MIDI controllers that are plugged in and that nothing uses. The operator adds 1 of them, or the marked ones together. */
export function FoundControllers() {
  const { io } = useFabric();
  const [marked, setMarked] = createSignal<readonly string[]>([]);
  const found = () => io.foundControllers();
  const mine = createMemo(() => found().filter((each) => marked().includes(keyOf(each))));
  const add = (controllers: readonly ControllerNow[]) => { setMarked([]); void io.addControllers(controllers); };
  const about = ({ profile, port }: ControllerNow) => `${profile === "Generic MIDI" ? "No profile fits" : "MIDI"} · ${port?.name}`;
  return (
    <section class="w-found" aria-label="Found">
      <header>
        <h4>Found</h4>
        <Show when={mine().length > 0}><Button label={`Add ${mine().length} selected`} onPress={() => add(mine())} /></Show>
      </header>
      <For each={found()} fallback={<p class="w-none">No other controller is plugged in</p>}>
        {(each) => (
          <div>
            <label>
              <input type="checkbox" checked={marked().includes(keyOf(each))} aria-label={`Select ${each.name}`} onChange={({ currentTarget }) => setMarked((was) => (currentTarget.checked ? [...was, keyOf(each)] : was.filter((key) => key !== keyOf(each))))} />
              <span><b>{each.name}</b><small>{about(each)}</small></span>
            </label>
            <Button label="Add" says={`Add ${each.name}`} onPress={() => add([each])} />
          </div>
        )}
      </For>
    </section>
  );
}
