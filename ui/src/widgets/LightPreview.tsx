import { createMemo, Show } from "solid-js";
import { createBodies, type LightOf, useLookOf } from "../fabric/light-of";
import { RigPicture } from "../fabric/RigPicture";
import { useFabric } from "../fabric/store";
import { createCues } from "../fabric/today-cues";
import { createLibrary } from "../fabric/today-library";
import { createShow } from "../fabric/today-show";
import { View } from "../fabric/View";
import { titleOfCue } from "./CueStack";

/** The light of the selected cue, else of the palette, the gobo or the FX that he selected in the Library, else of the selected cue stack: its cue that plays, as on its button, and cue 1 while it does not play. It does not go to the output. */
export function LightPreview() {
  const { part } = useFabric();
  const { runsOf, stack } = part(createShow);
  const bodies = part(createBodies);
  const { picked, recordOf } = part(createCues);
  const id = createMemo(() => stack()?.id);
  const cue = createMemo(() => picked()[0]?.number);
  const playing = createMemo(() => runsOf(id() ?? 0)?.cue);
  const library = part(createLibrary);
  /** The thing of the Library, for the fixtures that it is for now. */
  const thing = createMemo(() => { const item = cue() === undefined ? library.picked() : undefined; const what = item && library.meant(item.what); return what && "source" in what ? { name: item!.name, what } : undefined; });
  /** With 1 cue and none selected, the name of the cue stack says all. */
  const name = () => {
    const [of, number] = [stack(), cue() ?? playing() ?? 1];
    return thing()?.name ?? (of && (of.cues > 1 || cue() !== undefined) ? titleOfCue(of.name, number, recordOf(of.id, number)?.name) : of?.name ?? "");
  };
  const look = useLookOf(createMemo((): LightOf | undefined => {
    const [now, one, own] = [id(), cue() ?? playing(), thing()?.what];
    if (own) return { Add: { what: own.source, name: own.name, on: own.on, fixtures: own.fixtures, page: null, cell: null } };
    return now === undefined ? undefined : one === undefined ? { Stack: { stack: now } } : { Cue: { stack: now, cue: one } };
  }), () => true);
  return (
    <View name="Preview" reading={look.isWhite() ? `${name()} · Shown: white` : name()}>
      <Show when={thing() || stack()} fallback={<p class="s-none">Right-click a button, or select in the Library</p>}>
        <RigPicture label={`Preview of ${name()}`} bodies={bodies()} lights={look.lights()} path={look.path()} named />
      </Show>
    </View>
  );
}
