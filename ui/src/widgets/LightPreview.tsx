import { createMemo, Show } from "solid-js";
import { createBodies, type LightOf, useLightOf } from "../fabric/light-of";
import { RigPicture } from "../fabric/RigPicture";
import { useFabric } from "../fabric/store";
import { createShow } from "../fabric/today-show";
import { View } from "../fabric/View";

/** The light of the selected cue stack as it moves, before he plays it. It does not go to the output. */
export function LightPreview() {
  const { part } = useFabric();
  const { stack } = part(createShow);
  const bodies = part(createBodies);
  const id = createMemo(() => stack()?.id);
  const lights = useLightOf(createMemo((): LightOf | undefined => { const now = id(); return now === undefined ? undefined : { Stack: { stack: now } }; }), true);
  return (
    <View name="Preview" reading={stack()?.name ?? ""}>
      <Show when={stack()} fallback={<p class="s-none">Right-click a button, or select a cue stack in the Library, to see its light here. It does not go to the output.</p>}>
        {(now) => <RigPicture label={`Preview of ${now().name}`} bodies={bodies()} lights={lights()} />}
      </Show>
    </View>
  );
}
