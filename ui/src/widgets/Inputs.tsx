import { For } from "solid-js";
import { useFabric } from "../fabric/store";
import { View } from "../fabric/View";

/** The inputs of the desk: the MIDI controller, VirtualDJ and the audio input, each with its state and what it sends now. */
export function Inputs() {
  const { io } = useFabric();
  io.listen();
  const select = (id: ReturnType<typeof io.inputs>[number]["id"]) => { const at = io.chosen(); if (at.is !== "input" || at.id !== id) io.choose({ is: "input", id }); };
  return (
    <View name="Inputs" reading="">
      <div class="w-cards" role="listbox" aria-label="Inputs">
        <For each={io.inputs().map(({ id }) => id)}>
          {(id) => {
            const now = () => io.inputs().find((each) => each.id === id);
            return (
              <div class="w-device" role="option" tabindex={-1} aria-label={now()?.name} aria-selected={io.input()?.id === id} onFocus={() => select(id)} onPointerDown={() => select(id)}>
                <i data-lamp={now()?.lamp} />
                <b>{now()?.name}</b>
                <small>{now()?.says}</small>
              </div>
            );
          }}
        </For>
      </div>
    </View>
  );
}
