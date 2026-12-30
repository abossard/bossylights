import { For } from "solid-js";
import { RigPicture } from "../fabric/RigPicture";
import { createShow } from "../fabric/today-show";
import { createBodies, useLightOf } from "../fabric/light-of";
import { useFabric } from "../fabric/store";

/** The largest number of cues that 1 picture shows. */
const MOST = 4;

/** The light of a cue stack: its first cues side by side, or the active one while it plays. */
export function StackPicture(props: { stack: number }) {
  const { part } = useFabric();
  const { runsOf, stackOf } = part(createShow);
  const bodies = part(createBodies);
  const cues = () => {
    const active = runsOf(props.stack)?.cue;
    return active === undefined ? Array.from({ length: Math.min(MOST, stackOf(props.stack)?.cues ?? 0) }, (_, at) => at + 1) : [active];
  };
  const Cue = (of: { cue: number }) => {
    const lights = useLightOf(() => ({ Cue: { stack: props.stack, cue: of.cue } }));
    return <RigPicture label={`Cue ${of.cue}`} bodies={bodies()} lights={lights()} />;
  };
  return <span class="s-picture" aria-hidden="true"><For each={cues()}>{(cue) => <Cue cue={cue} />}</For></span>;
}
