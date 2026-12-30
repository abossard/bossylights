import { KEYS } from "../fabric/keys";
import { Press } from "../fabric/Press";
import { useFabric } from "../fabric/store";

/** Takes the last change of the show back. */
export function Undo() {
  const { live, act } = useFabric();
  return <div class="w-slot"><Press label="Undo" sub={KEYS.Undo} off={live().off("Undo")} onPress={() => act("Undo")} /></div>;
}
