import { For } from "solid-js";
import { KEYS } from "../fabric/keys";
import { Press } from "../fabric/Press";
import { useFabric } from "../fabric/store";

/** A press on each beat sets the tempo. It shows the tempo and the beat of the bar, also while an input gives them. */
export function Tap() {
  const { live, act } = useFabric();
  return (
    <div class="w-slot w-tap">
      <Press label={String(live().tempo)} says="Tap" sub={live().tempoFrom ?? `Tap ${KEYS.Tap}`} off={live().off("Tap")} onPress={() => act("Tap")} />
      <span class="w-beats"><For each={[0, 1, 2, 3]}>{(beat) => <i data-on={live().beat === beat ? "" : undefined} />}</For></span>
    </div>
  );
}
