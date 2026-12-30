import { KEYS } from "../fabric/keys";
import { Press } from "../fabric/Press";
import { useFabric } from "../fabric/store";

/** Blackout stays on until the next press. */
export function Blackout() {
  const { live, act } = useFabric();
  return <div class="w-blackout"><Press colour="danger" label="Blackout" sub={KEYS.Blackout} on={live().blackout} onPress={() => act("Blackout")} /></div>;
}
