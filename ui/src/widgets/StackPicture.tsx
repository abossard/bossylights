import { Index, Show } from "solid-js";
import { RigPicture } from "../fabric/RigPicture";
import { createShow } from "../fabric/today-show";
import { createBodies, useLookOf } from "../fabric/light-of";
import { useFabric } from "../fabric/store";

/** The largest number of cues that 1 picture shows. */
const MOST = 4;

/** The light of a cue stack: its first cues side by side, or the active one while it plays. `moves`: it shows the light as it goes on, also while the cue stack does not play. */
export function StackPicture(props: { stack: number; moves?: boolean }) {
  const { part } = useFabric();
  const { runsOf, stackOf } = part(createShow);
  const bodies = part(createBodies);
  const cues = () => {
    const active = runsOf(props.stack)?.cue;
    return active === undefined ? Array.from({ length: Math.min(MOST, stackOf(props.stack)?.cues ?? 0) }, (_, at) => at + 1) : [active];
  };
  const Cue = (of: { cue: number }) => {
    const look = useLookOf(() => ({ Cue: { stack: props.stack, cue: of.cue } }), () => props.moves === true || runsOf(props.stack) !== undefined);
    return (<>
      <RigPicture label={`Cue ${of.cue}`} bodies={bodies()} lights={look.lights()} path={look.path()} />
      <Show when={look.comes()}><svg class="s-comes" viewBox="0 0 16 4"><circle cx="2" cy="2" r="1.5" /><circle cx="8" cy="2" r="1.5" /><circle cx="14" cy="2" r="1.5" /></svg></Show>
      <Show when={look.isDark()}><svg class="s-no-light" viewBox="0 0 16 16"><circle cx="8" cy="8" r="6" /><path d="M4 12 12 4" /></svg></Show>
    </>);
  };
  return <span class="s-picture" aria-hidden="true"><Index each={cues()}>{(cue) => <Cue cue={cue()} />}</Index></span>;
}
