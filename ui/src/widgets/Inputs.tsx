import { createMemo, Index } from "solid-js";
import { useFabric } from "../fabric/store";
import { View } from "../fabric/View";
import { AudioInput } from "./AudioInput";
import { Found, type FoundDevice } from "./Found";

/** The inputs of the desk: the MIDI controllers, VirtualDJ and the audio input, each with its state and what it sends now. The audio input is the last one, and its device and its level come after it. Below them the controllers that nothing uses. */
export function Inputs() {
  const { io } = useFabric();
  type Row = ReturnType<typeof io.inputs>[number];
  const isChosen = ({ id, controller }: Row) => { const now = io.input(); return now?.id === id && now.controller === controller; };
  const select = (row: Row) => {
    // A press on the controller itself also ends the selection of its control.
    if (row.controller !== undefined) io.chooseController(row.controller);
    else if (!isChosen(row)) io.choose({ is: "input", id: row.id });
  };
  const found = createMemo(() => io.foundControllers().map((each): FoundDevice => ({ key: io.portKey(each), name: each.name, about: `${each.profile === "Generic MIDI" ? "No profile fits" : "MIDI"} · ${each.port?.name}`, says: each.name })));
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
        <div class="w-more" data-chosen={io.input()?.id === "audio" ? "" : undefined}><AudioInput /></div>
        <Found title="Found" none="Plug in a MIDI controller, and it appears here." of={found()} onAdd={(keys) => void io.addControllers(io.foundControllers().filter((each) => keys.includes(io.portKey(each))))} />
      </div>
    </View>
  );
}
