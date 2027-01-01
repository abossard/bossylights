import { KEYS } from "../fabric/keys";
import { Press } from "../fabric/Press";
import { useFabric, useInside } from "../fabric/store";
import { createProgrammerRows } from "../fabric/today-cues";

/** Takes each value out of the programmer. */
export function Release() {
  const { live, act, part } = useFabric();
  const { works } = useInside();
  // As many as Programmer values has rows.
  const count = () => part(createProgrammerRows).rows().length;
  return <div class="w-slot"><Press colour="manual" filled label={count() > 0 ? `Release ${count()}` : "Release"} says="Release" sub={KEYS.Release} keyOff={!works(KEYS.Release)} off={live().off("Release")} onPress={() => act("Release")} /></div>;
}
