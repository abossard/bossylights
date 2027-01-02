import { For } from "solid-js";
import { KEYS } from "../fabric/keys";
import { Press } from "../fabric/Press";
import { useFabric, useInside } from "../fabric/store";
import "./audio.css";

/** 4 presses on the beat set the tempo: the marks count the first 3. It shows the tempo and the beat of the bar, also while an input gives them. The small button selects the source of the tempo, over the dock. */
export function Tap() {
  const { live, act } = useFabric();
  const { edit, works } = useInside();
  const isOpen = () => { const mode = edit.mode(); return mode.is === "menu" && mode.widget === "tempo"; };
  return (
    <div class="w-slot w-tap" data-words={live().noBeat ? "" : undefined}>
      <Press label={live().noBeat ? "No beat" : String(live().tempo)} says="Tap" sub={live().tempoFrom ?? `Tap ${KEYS.Tap}`} keyOff={live().tempoFrom === undefined && !works(KEYS.Tap)} off={live().off("Tap")} onPress={() => act("Tap")} />
      <span class="w-beats"><For each={[0, 1, 2, 3]}>{(beat) => <i data-on={(live().taps > 0 ? beat < live().taps : live().beat === beat) ? "" : undefined} data-tap={live().taps > 0 ? "" : undefined} />}</For></span>
      <button type="button" class="w-from" data-opens aria-label="Tempo source" aria-expanded={isOpen()} title="Tempo source" onClick={({ currentTarget }) => edit.toggleMenu(currentTarget.closest(".w-tap")!.getBoundingClientRect().left / document.body.clientWidth, "tempo")}>▴</button>
    </div>
  );
}
