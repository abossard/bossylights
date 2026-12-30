import { Index } from "solid-js";
import { useFabric } from "../fabric/store";
import { View } from "../fabric/View";
import { FoundControllers } from "./FoundControllers";

/** The inputs of the desk: the MIDI controllers, VirtualDJ and the audio input, each with its state and what it sends now. Below them the controllers that nothing uses. */
export function Inputs() {
  const { io } = useFabric();
  io.listen();
  type Row = ReturnType<typeof io.inputs>[number];
  const isChosen = ({ id, controller }: Row) => { const now = io.input(); return now?.id === id && now.controller === controller; };
  const select = (row: Row) => {
    if (isChosen(row)) return;
    if (row.controller === undefined) io.choose({ is: "input", id: row.id });
    else io.chooseController(row.controller);
  };
  return (
    <View name="Inputs" reading="">
      <div class="w-inputs">
        <div class="w-cards" role="listbox" aria-label="Inputs">
          <Index each={io.inputs()}>
            {(now) => (
              <div class="w-device" role="option" tabindex={-1} aria-label={now().name} aria-selected={isChosen(now())} onFocus={() => select(now())} onPointerDown={() => select(now())}>
                <i data-lamp={now().lamp} />
                <b>{now().name}</b>
                <small>{now().says}</small>
              </div>
            )}
          </Index>
        </div>
        <FoundControllers />
      </div>
    </View>
  );
}
