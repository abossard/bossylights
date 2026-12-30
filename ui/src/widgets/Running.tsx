import { createMemo, For, Show } from "solid-js";
import { useLookOf } from "../fabric/light-of";
import { useFabric } from "../fabric/store";
import { createShow } from "../fabric/today-show";
import { View } from "../fabric/View";
import { Button, Fader } from "../kit/index";
import { StackPicture } from "./StackPicture";

/** The cue stacks that play, the latest first: each one with its cue, its level and Stop. One that waits under another one is in the line of that one. */
export function Running() {
  const { part } = useFabric();
  const { controlledBy, levelOf, placesOf, running, runsOf, setLevel, showStack, stackOf, stop } = part(createShow);
  const ids = createMemo(() => running().filter(({ under }) => under === undefined).map(({ id }) => id), [], { equals: (was, now) => was.join() === now.join() });
  const Row = (props: { id: number }) => {
    const stack = () => stackOf(props.id);
    const look = useLookOf(() => ({ Cue: { stack: props.id, cue: runsOf(props.id)?.cue ?? 1 } }), () => false);
    const says = () => {
      const [now, of] = [runsOf(props.id), stack()];
      if (now?.waits) return `Starts on the next ${placesOf(props.id).some(({ start }) => start === "Bar") ? "bar" : "beat"}`;
      const next = running().filter(({ under }) => under === props.id).map(({ id }) => stackOf(id)?.name);
      const left = now?.nextIn;
      const wait = left !== undefined && (of?.unit === "Beats" ? `next in ${left} ${left === 1 ? "beat" : "beats"}` : `next in ${left} s`);
      return [of && of.cues > 1 && [now?.cue === undefined ? `${of.cues} cues` : `Cue ${now.cue} of ${of.cues}`, wait].filter(Boolean).join(", "), look.isDark() && "No light of its own", next.length > 0 && `Then ${next.join(", ")}`].filter(Boolean).join(" · ");
    };
    return (
      <li aria-label={stack()?.name}>
        <button type="button" class="s-run" aria-label={`Select ${stack()?.name}`} onClick={() => showStack(props.id)}><StackPicture stack={props.id} /><span><span><b>{stack()?.name}</b> <i>{controlledBy(props.id, runsOf(props.id)?.cue ?? 1)}</i></span><small>{says()}</small></span></button>
        {/* Only Stop ends it: a drag to the left end keeps the lowest level. */}
        <div class="s-level"><Fader across label={`Level of ${stack()?.name}`} most={100} value={levelOf(props.id)} onChange={(percent) => void setLevel(props.id, Math.max(1, percent))} /></div>
        <Button local label="Stop" says={`Stop ${stack()?.name}`} onPress={() => void stop(props.id)} />
      </li>
    );
  };
  return (
    <View name="Running" reading={String(ids().length || "")}>
      <Show when={ids().length > 0} fallback={<p class="s-none">No cue stack plays.</p>}>
        <ul class="s-running" aria-label="Cue stacks that play"><For each={ids()}>{(id) => <Row id={id} />}</For></ul>
      </Show>
    </View>
  );
}
