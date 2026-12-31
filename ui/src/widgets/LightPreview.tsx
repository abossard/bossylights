import { createMemo, Show } from "solid-js";
import { createBodies, type LightOf, useLookOf } from "../fabric/light-of";
import { RigPicture } from "../fabric/RigPicture";
import { useFabric } from "../fabric/store";
import { createCues } from "../fabric/today-cues";
import { createLibrary } from "../fabric/today-library";
import { createShow } from "../fabric/today-show";
import { View } from "../fabric/View";

/** The light of the selected cue, else of the palette, the gobo or the FX that he selected in the Library, else of the selected cue stack, as it moves and before he plays it. It does not go to the output. */
export function LightPreview() {
  const { part } = useFabric();
  const { stack } = part(createShow);
  const bodies = part(createBodies);
  const { picked } = part(createCues);
  const id = createMemo(() => stack()?.id);
  const cue = createMemo(() => picked()[0]?.number);
  const library = part(createLibrary);
  /** The thing of the Library, for the fixtures that it is for now. */
  const thing = createMemo(() => { const item = cue() === undefined ? library.picked() : undefined; const what = item && library.meant(item.what); return what && "source" in what ? { name: item!.name, what } : undefined; });
  const name = () => thing()?.name ?? [stack()?.name, cue() !== undefined && `cue ${cue()}`].filter(Boolean).join(", ");
  const look = useLookOf(createMemo((): LightOf | undefined => {
    const [now, one, own] = [id(), cue(), thing()?.what];
    if (own) return { Add: { what: own.source, name: own.name, on: own.on, fixtures: own.fixtures, page: null, cell: null } };
    return now === undefined ? undefined : one === undefined ? { Stack: { stack: now } } : { Cue: { stack: now, cue: one } };
  }), () => true);
  return (
    <View name="Preview" reading={look.isDark() ? `${name()}, shown in white` : name()}>
      <Show when={thing() || stack()} fallback={<p class="s-none">Right-click a button, or select a cue or an item in the Library, to preview it here. The DMX output does not change.</p>}>
        <RigPicture label={`Preview of ${name()}`} bodies={bodies()} lights={look.lights()} path={look.path()} named />
      </Show>
    </View>
  );
}
