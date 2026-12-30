import { createSignal, Show } from "solid-js";

/** A gobo as its light: the picture, or with no picture its number in a broken ring. `picture` is the name in the fixture file, for example "Robe/gobo00036.svg". */
export function Gobo(props: { picture: string | undefined; name: string }) {
  const [missing, setMissing] = createSignal<string>();
  const source = () => props.picture && props.picture !== missing() ? `gobos/${props.picture.replace(/\.\w+$/, "")}.webp` : undefined;
  return (
    <span class="k-gobo" aria-hidden="true">
      <Show when={source()} fallback={<i>{props.name.match(/\d+/)?.[0] ?? "?"}</i>}>
        {(address) => <img src={address()} alt="" draggable={false} onError={() => setMissing(props.picture)} />}
      </Show>
    </span>
  );
}
