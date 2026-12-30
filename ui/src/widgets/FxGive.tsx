import { createMemo, createSignal, For, Show } from "solid-js";
import { fileOf, isShape, keyOfPattern, LAYER, moveOf, type Pattern } from "../fabric/fx";
import { Attributes } from "../fabric/SelectAll";
import { useFabric } from "../fabric/store";
import { createFx } from "../fabric/today-fx";
import { type Attribute, coloursOf, createGive, layerOf, SHAPES } from "../fabric/today-give";
import { View } from "../fabric/View";
import { Button, Fader } from "../kit/index";
import { FxChoice } from "./FxChoice";
import { FxFilm } from "./FxFilm";
import "./cues.css";
import "./fx.css";

const EVERY = "All";
const ATTRIBUTES: readonly Attribute[] = ["Intensity", "Colour", "Position"];
/** The width and the height of the largest movement, in degrees. */
const WIDEST = [180, 120] as const;
const numbered = (values: readonly number[]) => Object.fromEntries(values.map((value) => [String(value), value]));
const BEATS = numbered([1, 2, 4, 8, 16]);
const FLASHES = numbered([1, 2, 4, 8]);

/** The FX for the selected fixtures: the scripts that are favourites, and the shapes of each attribute. A press gives one to the selection, and a second press takes it away. */
export function FxGive() {
  const { goTo, isOpen, light, part, say, selected, targets } = useFabric();
  const { favourites, nameOf, scripts } = part(createFx);
  const give = part(createGive);
  const { bodies } = light();
  const [only, setOnly] = createSignal<string>(isOpen("stage") ? "Position" : EVERY);
  const files = createMemo(() => scripts().filter(({ file }) => favourites().has(file) && !isShape(file)).map(({ file }): Pattern => ({ Script: file })));
  const chosen = createMemo(() => { const ids = new Set(selected("Fixture").map(({ id }) => id)); return bodies().filter(({ fixture }) => ids.has(fixture)); });
  /** Why the selection cannot have an FX of this attribute. A group with no fixture keeps it for the fixtures that come into it. */
  const off = (attribute: Attribute) => {
    if (targets().length === 0) return "Select a group or a fixture first";
    if (chosen().length === 0) return undefined;
    const can = chosen().some(({ form, heads }) => (attribute === "Position" ? form === "Mover" : heads > 0));
    return can ? undefined : attribute === "Position" ? "The selected fixtures have no pan and tilt" : "The selected fixtures have no intensity and no colour";
  };
  const Tile = (props: { attribute: Attribute; of: Pattern }) => {
    const why = () => off(props.attribute);
    const isOn = () => { const now = layerOf(give.fx(), props.attribute); return now !== undefined && keyOfPattern(now.draws) === keyOfPattern(props.of); };
    return (
      <div class="x-tile" data-on={isOn() ? "" : undefined}>
        <button type="button" aria-label={nameOf(props.of)} aria-pressed={isOn()} aria-disabled={why() ? "true" : undefined} title={why() ?? nameOf(props.of)} onClick={() => { const no = why(); if (no) say(no); else give.press(props.attribute, props.of); }}>
          <FxFilm layers={[{ ...LAYER, colours: coloursOf(props.attribute), draws: props.of }]} /><b>{nameOf(props.of)}</b>
        </button>
      </div>
    );
  };
  const Settings = (props: { attribute: Attribute }) => {
    const layer = () => layerOf(give.fx(), props.attribute)!;
    const move = () => moveOf(layer());
    const own = (name: string) => scripts().find(({ file }) => file === fileOf(layer()))?.properties.find((each) => each.name === name);
    const valueOf = (name: string) => { const setting = own(name); return setting && Number(layer().settings[name] ?? setting.value); };
    const setOwn = (name: string, to: number) => give.set(props.attribute, { settings: { ...layer().settings, [name]: String(Math.round(to)) } });
    const size = () => { const now = move(); return now ? (now.width / WIDEST[0]) * 100 : valueOf("size"); };
    const spread = () => move()?.spread ?? valueOf("spread");
    const setSize = (to: number) => { const now = move(); if (now) give.set(props.attribute, { draws: { Move: { ...now, width: Math.round((WIDEST[0] * to) / 100), height: Math.round((WIDEST[1] * to) / 100) } } }); else setOwn("size", to); };
    const setSpread = (to: number) => { const now = move(); if (now) give.set(props.attribute, { draws: { Move: { ...now, spread: Math.round(to) } } }); else setOwn("spread", to); };
    const setBoth = (size: number, spread: number) => { const now = move(); give.set(props.attribute, now ? { draws: { Move: { ...now, width: Math.round((WIDEST[0] * size) / 100), height: Math.round((WIDEST[1] * size) / 100), spread } } } : { settings: { ...layer().settings, size: String(size), spread: String(spread) } }); };
    /** A drag in the large picture: up and down sets the size, to the left and the right the spread. */
    const drag = (event: PointerEvent & { currentTarget: HTMLElement }) => {
      if (event.button !== 0) return;
      const box = event.currentTarget;
      const [x, y, first, second] = [event.clientX, event.clientY, size() ?? 0, spread() ?? 0];
      const fit = (value: number) => Math.round(Math.max(0, Math.min(100, value)));
      box.setPointerCapture(event.pointerId);
      box.onpointermove = (to) => setBoth(fit(first - ((to.clientY - y) / box.clientHeight) * 100), fit(second + ((to.clientX - x) / box.clientWidth) * 100));
      box.onlostpointercapture = () => { box.onpointermove = null; };
    };
    /** The settings of the FX that he has just pressed come into view. Only the body of the widget scrolls. */
    const show = (element: HTMLElement) => queueMicrotask(() => { const list = element.closest(".f-body"); if (list) list.scrollTop += Math.max(0, element.getBoundingClientRect().bottom - list.getBoundingClientRect().bottom); });
    return (
      <div ref={show} class="x-given">
        <Show when={size() !== undefined && spread() !== undefined}>
          <div class="x-large" title="Drag up or down for the size, to the left or the right for the spread" onPointerDown={drag}>
            <FxFilm layers={[layer()]} /><span>Drag: ↕ size {Math.round(size()!)}, ↔ spread {Math.round(spread()!)}</span>
          </div>
        </Show>
        <Show when={move() !== undefined}><FxChoice label="Beats for 1 cycle" of={BEATS} now={layer().round} onPick={(round) => give.set(props.attribute, { round })} /></Show>
        <Show when={valueOf("beats")}>{(beats) => <FxChoice label="Beats for 1 cycle" of={BEATS} now={beats()} onPick={(to) => setOwn("beats", to)} />}</Show>
        <Show when={valueOf("flashes")}>{(flashes) => <FxChoice label="Flashes in 1 beat" of={FLASHES} now={flashes()} onPick={(to) => setOwn("flashes", to)} />}</Show>
        <Show when={size() !== undefined}><div class="x-amount"><Fader across label="Size" most={100} value={size()!} says={String(Math.round(size()!))} onChange={setSize} /></div></Show>
        <Show when={spread() !== undefined}><div class="x-amount"><Fader across label="Spread" most={100} value={spread()!} says={String(Math.round(spread()!))} onChange={setSpread} /></div></Show>
      </div>
    );
  };
  return (
    <View name="FX" reading="" tools={<Attributes label="FX that show" of={[EVERY, ...ATTRIBUTES]} picked={only()} onPick={setOnly} />}>
      <div class="x-list">
        <Show when={only() === EVERY}>
          <section aria-label="Scripts">
            <header><h3>Scripts</h3><Button local label="All FX…" title="All scripts and shapes, with a large preview, layers and settings" onPress={() => goTo("fxLibrary")} /></header>
            <div class="x-tiles"><For each={files()}>{(pattern) => <Tile attribute="Colour" of={pattern} />}</For></div>
          </section>
        </Show>
        <For each={ATTRIBUTES.filter((attribute) => only() === EVERY || only() === attribute)}>
          {(attribute) => (
            <section aria-label={attribute}>
              <h3>{attribute}</h3>
              <div class="x-tiles">
                <For each={SHAPES[attribute]}>{(pattern) => <Tile attribute={attribute} of={pattern} />}</For>
                <div class="x-tile" data-on={give.isOff() ? "" : undefined}>
                  <button type="button" aria-label={`No FX, ${attribute}`} aria-pressed={give.isOff()} aria-disabled={off(attribute) ? "true" : undefined} title={off(attribute) ?? "Stops all FX on the selected fixtures, including FX from cue stacks"} onClick={() => { const no = off(attribute); if (no) say(no); else give.pressOff(); }}><i class="x-film x-none" /><b>No FX</b></button>
                </div>
              </div>
              <Show when={layerOf(give.fx(), attribute)}><Settings attribute={attribute} /></Show>
            </section>
          )}
        </For>
      </div>
    </View>
  );
}
