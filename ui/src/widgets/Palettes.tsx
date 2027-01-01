import { createEffect, createSignal, For, on, Show } from "solid-js";
import { BASIC_COLOURS } from "../engine-api";
import { bring } from "../fabric/bring";
import { Press } from "../fabric/Press";
import { Attributes } from "../fabric/SelectAll";
import { useFabric } from "../fabric/store";
import { createPalettes, type Palette, type PaletteKind } from "../fabric/today-cues";
import { createUses } from "../fabric/used";
import { View } from "../fabric/View";
import { Button, Gobo, InPlace, Name } from "../kit/index";
import { nameFault } from "../refusals";
import "./cues.css";

const KINDS: readonly PaletteKind[] = ["Colour", "Position", "Beam"];
const EVERY = "All";

/** The colours, the positions and the beams of the show. A press sets the selected fixtures. While Edit is on, a press on a palette gives it the values of the selected fixtures, and × removes it. */
export function Palettes() {
  const { isOpen, part, say, values: { tab } } = useFabric();
  const palettes = part(createPalettes);
  const uses = part(createUses);
  const { of, off, naming, setNaming } = palettes;
  const [only, setOnly] = createSignal<string>(isOpen("stage") ? "Position" : EVERY);
  const [editing, setEditing] = createSignal<PaletteKind>();
  createEffect(on(palettes.stored, (now) => now && only() !== now.kind && setOnly(EVERY), { defer: true }));
  /** Does it, or says why the selected fixtures cannot. */
  const unlessOff = (kind: PaletteKind, does: () => void) => { const why = off(kind); if (why === undefined) does(); else say(why); };

  const One = (props: { kind: PaletteKind; palette: Palette }) => {
    const { kind } = props;
    const { palette } = props;
    const { name, colour, picture: gobo } = palette;
    let place: HTMLSpanElement | undefined;
    const isStored = () => (palettes.storedAs(kind, name) ? "" : undefined);
    bring(() => place, () => palettes.storedAs(kind, name));
    const isEditing = () => editing() === kind;
    const isNaming = () => { const now = naming(); return now?.kind === kind && now.name === name; };
    const picture = () => <><Show when={colour}><i data-dot={kind === "Position" ? "" : undefined} style={{ background: colour }} aria-hidden="true" /></Show><Show when={gobo}><span class="c-gobo"><Gobo picture={gobo} name={name} /></span></Show></>;
    return (
      <Show when={isEditing() || isNaming()} fallback={
        <span class="c-palette" data-stored={isStored()} ref={(element) => { place = element; }}><button type="button" title={name} aria-disabled={off(kind) !== undefined ? "true" : undefined} onClick={() => unlessOff(kind, () => void palettes.apply(kind, palette))} onDblClick={() => setNaming({ kind, name })}>{picture()}<b><Name of={name} /></b></button></span>
      }>
        <span class="c-palette" data-editing="" data-stored={isStored()} ref={(element) => { place = element; }}>
          {picture()}
          <InPlace label={`Name of ${name}`} value={name} open={isNaming()} refuse={nameFault} onText={(to) => palettes.rename(kind, palette, to)} onDone={() => { if (isNaming()) setNaming(undefined); }} />
          <Show when={isEditing()}>
            <button type="button" aria-label={`Replace ${name}`} title="From: selection" aria-disabled={off(kind) !== undefined ? "true" : undefined} onClick={() => unlessOff(kind, () => void palettes.store(kind, palette))}>Replace</button>
            <button type="button" aria-label={`Remove ${name}`} title={["Remove", uses.palette(kind, name)].filter(Boolean).join(" · ")} onClick={() => void palettes.remove(kind, palette)}>×</button>
          </Show>
        </span>
      </Show>
    );
  };

  return (
    <View name="Palettes" reading="" tools={<Attributes label="Palettes that show" of={[EVERY, ...KINDS]} picked={only()} onPick={setOnly} />}>
      <div class="c-palettes">
        <For each={KINDS.filter((kind) => only() === EVERY || only() === kind)}>
          {(kind) => (
            <section aria-label={kind} data-now={tab() === kind ? "" : undefined}>
              <header>
                <h4>{kind}</h4>
                <Button local kind="toggle" label={editing() === kind ? "Done" : "Edit"} says={`Edit the palettes of ${kind}`} state={editing() === kind ? "on" : "off"} {...(of(kind).length === 0 && editing() !== kind ? { off: { by: "" } } : {})} onPress={() => setEditing((now) => (now === kind ? undefined : kind))} />
                <Press label="Store" says={`Store ${kind}`} title="New palette from: selection" off={off(kind)} onPress={() => unlessOff(kind, () => void palettes.store(kind))} />
              </header>
              <div><For each={of(kind)} fallback={<><p class="c-none">None · Set values, then Store</p><Show when={kind === "Colour"}><Press label={`Add ${BASIC_COLOURS.length} colours`} title={BASIC_COLOURS.map(({ name }) => name).join(", ")} onPress={() => void palettes.addBasicColours()} /></Show></>}>{(palette) => <One kind={kind} palette={palette} />}</For></div>
            </section>
          )}
        </For>
      </div>
    </View>
  );
}
