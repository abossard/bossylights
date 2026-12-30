import { KEYS } from "../fabric/keys";
import { Press } from "../fabric/Press";
import { useFabric } from "../fabric/store";

/** Takes each value out of the programmer. */
export function Release() {
  const { live, act } = useFabric();
  return <div class="w-slot"><Press colour="manual" filled label="Release" sub={KEYS.Release} off={live().off("Release")} onPress={() => act("Release")} /></div>;
}
