import { createSignal, For, Show } from "solid-js";
import { BASIC_COLOURS } from "../engine-api";
import { Press } from "../fabric/Press";
import { useFabric } from "../fabric/store";
import { createPalettes, type Palette, type PaletteKind } from "../fabric/today-cues";
import { View } from "../fabric/View";
import { Button, InPlace, named, Picker } from "../kit/index";
import "./cues.css";

const KINDS: readonly PaletteKind[] = ["Colour", "Position"];
const EVERY = "All";

/** The colours and the positions of the show. A press sets the selected fixtures. While Edit is on, a press on a palette gives it the values of the selected fixtures, and × removes it. */
export function Palettes() {
  const { part, say } = useFabric();
  const palettes = part(createPalettes);
  const { of, off, naming, setNaming } = palettes;
  const [only, setOnly] = createSignal<string>(EVERY);
  const [editing, setEditing] = createSignal<PaletteKind>();
  /** Does it, or says why the selected fixtures cannot. */
  const unlessOff = (kind: PaletteKind, does: () => void) => { const why = off(kind); if (why === undefined) does(); else say(why); };

  const One = (props: { kind: PaletteKind; palette: Palette }) => {
    const { kind } = props;
    const { name, colour } = props.palette;
    const isEditing = () => editing() === kind;
    const isNaming = () => { const now = naming(); return now?.kind === kind && now.name === name; };
    const picture = () => <Show when={colour}><i style={{ background: colour }} aria-hidden="true" /></Show>;
    return (
      <Show when={isEditing() || isNaming()} fallback={
        <span class="c-palette"><button type="button" title={name} aria-disabled={off(kind) !== undefined ? "true" : undefined} onClick={() => unlessOff(kind, () => void palettes.apply(kind, name))} onDblClick={() => setNaming({ kind, name })}>{picture()}<b>{name}</b></button></span>
      }>
        <span class="c-palette" data-editing="">
          {picture()}
          <InPlace label={`Name of ${name}`} value={name} open={isNaming()} onText={(to) => void palettes.rename(kind, name, to)} onDone={() => { if (isNaming()) setNaming(undefined); }} />
          <Show when={isEditing()}>
            <button type="button" aria-label={`Replace ${name}`} title="Store the values of the selected fixtures in this palette" aria-disabled={off(kind) !== undefined ? "true" : undefined} onClick={() => unlessOff(kind, () => void palettes.store(kind, name))}>Replace</button>
            <button type="button" aria-label={`Remove ${name}`} onClick={() => void palettes.remove(kind, name)}>×</button>
          </Show>
        </span>
      </Show>
    );
  };

  return (
    <View name="Palettes" reading="" tools={<Picker kind="segments" label="Palettes that show" options={named([EVERY, ...KINDS])} picked={only()} onPick={setOnly} />}>
      <div class="c-palettes">
        <For each={KINDS.filter((kind) => only() === EVERY || only() === kind)}>
          {(kind) => (
            <section aria-label={kind}>
              <header>
                <h4>{kind}</h4>
                <Button local kind="toggle" label={editing() === kind ? "Done" : "Edit"} says={`Edit the palettes of ${kind}`} state={editing() === kind ? "on" : "off"} onPress={() => setEditing((now) => (now === kind ? undefined : kind))} />
                <Press label="Store" says={`Store ${kind}`} title="A new palette with the values of the selected fixtures" off={off(kind)} onPress={() => unlessOff(kind, () => void palettes.store(kind))} />
              </header>
              <div><For each={of(kind)} fallback={<><p class="c-none">None yet. Set the values, then press Store.</p><Show when={kind === "Colour"}><Press label={`Add ${BASIC_COLOURS.length} colours`} title={BASIC_COLOURS.map(({ name }) => name).join(", ")} onPress={() => void palettes.addBasicColours()} /></Show></>}>{(palette) => <One kind={kind} palette={palette} />}</For></div>
            </section>
          )}
        </For>
      </div>
    </View>
  );
}
