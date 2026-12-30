import { useFabric } from "../fabric/store";
import { Fader } from "../kit/index";

/** Only a drag moves it: a press by mistake must not make the stage dark. */
export function GrandMaster() {
  const { live, act } = useFabric();
  return (
    <div class="w-master" data-low={live().master < 10 ? "" : undefined}>
      <Fader across label="Grand Master" most={100} value={live().master} onChange={(percent) => act("Grand Master", percent)} />
    </div>
  );
}
