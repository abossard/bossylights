import { KEYS } from "../fabric/keys";
import { Press } from "../fabric/Press";
import { useFabric, useInside } from "../fabric/store";

/** Stops each cue stack and each song, turns PERFORM off, and ends each test of an output. */
export function StopAll() {
  const { live, act } = useFabric();
  const { works } = useInside();
  return <div class="w-slot"><Press label="Stop all" sub={KEYS["Stop all"]} keyOff={!works(KEYS["Stop all"])} off={live().off("Stop all")} onPress={() => act("Stop all")} /></div>;
}
