import { For, Show } from "solid-js";
import type { SongPhase } from "../fabric/today-song";

/** The phases of a song as 1 line of tones: the Drop is the brightest. A song with no phase has 1 dark line. */
export function PhaseTones(props: { phases: readonly SongPhase[] }) {
  const words = () => (props.phases.length > 0 ? `Phases: ${props.phases.map(({ name }) => name).join(", ")}` : "No phases");
  return (
    <span class="w-tones" role="img" aria-label={words()}>
      <For each={props.phases}>
        {({ label, start, end }, at) => {
          const gap = () => start - (props.phases[at() - 1]?.end ?? 0);
          return <><Show when={gap() > 0}><i style={{ "flex-grow": gap() }} /></Show><i data-phase={label} style={{ "flex-grow": end - start }} /></>;
        }}
      </For>
    </span>
  );
}
