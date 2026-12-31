import { createMemo, createSignal, For, Show, type JSX } from "solid-js";
import { Button } from "../kit/index";

/** A device that is there and that the show does not use. `says` is its name for the buttons, when another device can have the same name. */
export interface FoundDevice { key: string; name: string; about: string; says: string; pressed?: boolean }

/** The devices that are there and that the show does not use: on the network, or plugged in. The operator adds 1 of them, or the marked ones together. */
export function Found(props: { title: string; none: string; of: readonly FoundDevice[]; onAdd: (keys: readonly string[]) => void; children?: JSX.Element }) {
  const [marked, setMarked] = createSignal<readonly string[]>([]);
  const mine = createMemo(() => props.of.map(({ key }) => key).filter((key) => marked().includes(key)));
  const add = (keys: readonly string[]) => { setMarked([]); props.onAdd(keys); };
  return (
    <section class="w-found" aria-label={props.title}>
      <header>
        <h4>{props.title}</h4>
        <Show when={mine().length > 0}><Button label={`Add ${mine().length} selected`} onPress={() => add(mine())} /></Show>
        {props.children}
      </header>
      <For each={props.of} fallback={<p class="w-none">{props.none}</p>}>
        {({ key, name, about, says, pressed }) => (
          <div data-pressed={pressed ? "" : undefined}>
            <label>
              <input type="checkbox" checked={marked().includes(key)} aria-label={`Select ${says}`} onChange={({ currentTarget }) => setMarked((was) => (currentTarget.checked ? [...was, key] : was.filter((each) => each !== key)))} />
              <span><b>{name}</b><small>{about}</small></span>
            </label>
            <Button label="Add" says={`Add ${says}`} onPress={() => add([key])} />
          </div>
        )}
      </For>
    </section>
  );
}
