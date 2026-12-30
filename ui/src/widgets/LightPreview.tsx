import { createMemo, Show } from "solid-js";
import { createBodies, type LightOf, useLookOf } from "../fabric/light-of";
import { RigPicture } from "../fabric/RigPicture";
import { useFabric } from "../fabric/store";
import { createCues } from "../fabric/today-cues";
import { createShow } from "../fabric/today-show";
import { View } from "../fabric/View";

/** The light of the selected cue, else of the selected cue stack as it moves, before he plays it. It does not go to the output. */
export function LightPreview() {
  const { part } = useFabric();
  const { stack } = part(createShow);
  const bodies = part(createBodies);
  const { picked } = part(createCues);
  const id = createMemo(() => stack()?.id);
  const cue = createMemo(() => picked()[0]?.number);
  const name = () => [stack()?.name, cue() !== undefined && `cue ${cue()}`].filter(Boolean).join(", ");
  const look = useLookOf(createMemo((): LightOf | undefined => { const now = id(); const one = cue(); return now === undefined ? undefined : one === undefined ? { Stack: { stack: now } } : { Cue: { stack: now, cue: one } }; }), () => true);
  return (
    <View name="Preview" reading={look.isDark() ? `${name()}, shown in white` : name()}>
      <Show when={stack()} fallback={<p class="s-none">Right-click a button, or select a cue or a cue stack, to preview it here. The DMX output does not change.</p>}>
        <RigPicture label={`Preview of ${name()}`} bodies={bodies()} lights={look.lights()} path={look.path()} />
      </Show>
    </View>
  );
}
