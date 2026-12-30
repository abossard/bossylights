import { useFabric } from "../fabric/store";
import { Status } from "../kit/index";

/** Whether each output works. */
export function RigState() {
  const { live } = useFabric();
  return <div class="w-rig"><Status kind="lamp" name="Rig" colour={live().rig.lamp} label={live().rig.says} /></div>;
}
