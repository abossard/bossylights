import { For, Show } from "solid-js";
import type { Song } from "./picture";

type Data = Song["data"];
type Parts = Extract<Data, { Read: unknown }>["Read"];
type Phase = Parts["phases"][number];
type LeftOut = Parts["left_out"][number];

const partsOf = (data: Data) => (typeof data === "object" ? data.Read : undefined);

/** Why a song has no phases. `undefined` while it has them. */
export function noPhases(data: Data): string | undefined {
  if (partsOf(data)?.phases.length) return undefined;
  if (data === "NewForm") return "No phases. The song data has a new form. Update Bossylights.";
  return data === "Unread" ? "No phases. The desk cannot read the song data." : "No phases";
}

/** What the desk says about a phase: its label, its first bar counted from 1, and the confidence of the analysis or the program that corrected it. */
function phaseText(phase: Phase): string {
  const start = `${phase.label}, bar ${phase.start_bar + 1}`;
  if (phase.from !== "Analysis") return `${start}, corrected in ${phase.from}`;
  if (phase.confidence === null) return start;
  return `${start}, confidence ${phase.confidence === 50 ? "unknown" : `${phase.confidence} %`}`;
}

/** The phases of a song as one strip, each as wide as its part of the song. The words come from CSS, so a list item reads only its title and its length. */
export function PhaseStrip(props: { data: Data }) {
  const phases = () => partsOf(props.data)?.phases ?? [];
  return (
    <div role="img" class="phase-strip" aria-label={noPhases(props.data) ?? `Phases: ${phases().map((phase) => phase.label).join(", ")}`} data-word={noPhases(props.data)}>
      <For each={phases()}>{(phase) => <span data-word={phase.label} style={{ flex: `${phase.end - phase.start} 1 0` }} />}</For>
    </div>
  );
}

/** Why the phases go without the corrections of a program. */
const leftOutText = ({ of, new_form }: LeftOut) => (new_form ? `The corrections of ${of} have a new form. Update Bossylights.` : `The desk cannot read the corrections of ${of}.`);

/** The phases of the open song, one text for each, or why it has none. Its height is always the same, and it scrolls. */
export function PhaseList(props: { data: Data }) {
  return (
    <div class="phase-list">
      <For each={partsOf(props.data)?.left_out}>{(file) => <small class="label">{leftOutText(file)}</small>}</For>
      <Show when={noPhases(props.data) === undefined} fallback={<small class="label">{noPhases(props.data)}</small>}>
        <div role="group" aria-label="Phases">
          <For each={partsOf(props.data)?.phases}>{(phase) => <span>{phaseText(phase)}</span>}</For>
        </div>
      </Show>
    </div>
  );
}
