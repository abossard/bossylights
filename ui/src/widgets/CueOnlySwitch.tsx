import { useInside } from "../fabric/store";
import { createCues } from "../fabric/today-cues";
import { named, Picker } from "../kit/index";

const ONLY = "Cue only";

/** On the line of actions: how a change of a cue goes on to the next cues. */
export function CueOnlySwitch() {
  const cues = useInside().part(createCues);
  return (
    <div class="f-switch">
      <Picker kind="segments" label="Changes of a cue" options={named(["Tracking", ONLY])} picked={cues.isCueOnly() ? ONLY : "Tracking"} onPick={(name) => void cues.setCueOnly(name === ONLY)} />
    </div>
  );
}
