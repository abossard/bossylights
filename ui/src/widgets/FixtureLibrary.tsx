import { createEffect, createSignal, For, onCleanup } from "solid-js";
import { isSame } from "../fabric/adding";
import { useFabric } from "../fabric/store";
import type { FixtureType } from "../fabric/things";
import { View } from "../fabric/View";
import { Field } from "../kit/index";

/** As in "Moving Head, 14 or 16 ch". */
const saysOf = ({ kind, modes }: FixtureType) => `${kind} · ${[...new Set(modes.map(({ channels }) => channels))].sort((a, b) => a - b).join(", ")} ch`;

/** The fixture types that the engine finds for a text. Fixture details shows the selected one. A drag or a double press adds a fixture. */
export function FixtureLibrary() {
  const { add, holdNew, pick, picked, search } = useFabric();
  const [text, setText] = createSignal("");
  const [found, setFound] = createSignal<readonly FixtureType[]>([]);
  // The answer for an older text is thrown away.
  createEffect(() => {
    const typed = text();
    let isLast = true;
    onCleanup(() => { isLast = false; });
    void search(typed).then((types) => { if (isLast) setFound(types); });
  });
  const isPicked = (type: FixtureType) => { const now = picked(); return now !== undefined && isSame(now.type, type); };
  return (
    <View name="Fixture library" reading={text() === "" ? "" : String(found().length)}>
      <div class="w-library">
        <div data-goal="search"><Field kind="search" label="Search the library" placeholder="Name or maker  ⌘K" value={text()} onText={setText} /></div>
        <div class="w-types" role="listbox" aria-label="Fixture types">
          <For each={found()} fallback={<p>{text() === "" ? "Type a part of the name or of the maker" : "No type in the library has this text"}</p>}>
            {(type) => (
              <div class="w-type" role="option" tabindex={-1} aria-label={`${type.maker} ${type.model}`} aria-selected={isPicked(type)} title={`${type.maker} ${type.model}`} data-kind={type.kind} onFocus={() => pick(type)} onPointerDown={(event) => holdNew(type, event)} onDblClick={add}>
                <i />
                <b>{type.model}</b>
                <span>{type.maker} · {saysOf(type)}</span>
              </div>
            )}
          </For>
        </div>
      </div>
    </View>
  );
}
