import { Index, Show } from "solid-js";
import type { Engine } from "./engine";
import { Button } from "./kit/index";
import { STILL_READS } from "./Phases";
import type { Song } from "./picture";
import { commandError } from "./refusals";
import { barsOfGrid } from "./song-time";
import type { Scale } from "./time-scale";
import { TimelineRow } from "./TimelineRow";
import { barLines, Drawing } from "./Waveform";

type SourceGrid = Song["all_grids"][number];

const SOURCE_WORDS: Record<SourceGrid["from"], string> = { Bossylights: "Bossylights", Musicky: "Musicky", VirtualDj: "VirtualDJ", Analysis: "Analysis", Tag: "BPM tag" };

/** Selects the beat grid of `from` for the open song. Gives the reason of a refusal, or an empty text. */
export const selectGrid = async (engine: Engine, from: SourceGrid["from"]): Promise<string> => commandError(await engine.command({ SelectGrid: { grid: from } }), "song") ?? "";

interface Props {
  engine: Engine;
  grids: SourceGrid[];
  data: Song["data"];
  scale: Scale;
  onPress: (x: number) => void;
  /** Gets the time in ms of each draw. */
  onDrawn: (ms: number) => void;
  say: (reason: string) => void;
}

/** The row Grids of the Timeline (PHASE-GRID): for each source with a beat grid its bars, and a button that selects it for the song. The button of the grid that counts is on. */
export function AllGrids(props: Props) {
  return (
    <TimelineRow tall name="Grids" head={<Show when={props.grids.length === 0}><small class="label" aria-hidden="true">Grids</small></Show>} onPress={props.onPress}>
      <div class="timeline-grids">
        <Index each={props.grids} fallback={<small class="label">{props.data === "Reading" ? STILL_READS : "No beat grid"}</small>}>
          {(each) => (
            <div>
              <Button kind="toggle" label={SOURCE_WORDS[each().from]} state={each().counts ? "on" : "off"} onPress={() => void selectGrid(props.engine, each().from).then(props.say)} />
              <Drawing name={`Bars of ${SOURCE_WORDS[each().from]}`} scale={props.scale} draw={(sheet) => barLines(sheet, barsOfGrid(each().grid))} onDrawn={props.onDrawn} />
            </div>
          )}
        </Index>
      </div>
    </TimelineRow>
  );
}
