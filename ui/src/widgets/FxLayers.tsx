import { createMemo, createSignal, For, Show, untrack } from "solid-js";
import { moveOf, type Layer } from "../fabric/fx";
import { useFabric } from "../fabric/store";
import { createFx } from "../fabric/today-fx";
import { View } from "../fabric/View";
import { Button, Fader, named, Picker } from "../kit/index";
import { FxFilm } from "./FxFilm";
import "./fx.css";
import { counted } from "../counted.ts";

const JOINS: readonly Layer["join"][] = ["Normal", "Mask", "Add", "Subtract"];

/** The layers of the FX, the highest one first. A drag changes their order. */
export function FxLayers() {
  const { setOpen, part } = useFabric();
  const { fx, isAdding, layer, move, nameOf, remove, set, setAdding, setLayer } = part(createFx);
  let list: HTMLUListElement | undefined;
  /** The layer that he drags, and the place where it goes, from 0 for the lowest one. */
  const [held, setHeld] = createSignal<{ key: number; to: number }>();
  const keys = createMemo(() => fx().layers.map(({ key }) => key).reverse(), [], { equals: (was, now) => was.join() === now.join() });
  const placeOf = (key: number) => keys().length - 1 - keys().indexOf(key);
  const under = (y: number) => { const rows = [...list!.children]; const row = rows.findIndex((each) => y < each.getBoundingClientRect().bottom); return keys().length - 1 - (row < 0 ? rows.length - 1 : row); };
  const Row = (props: { of: number }) => {
    const own = createMemo<Layer>((was) => fx().layers.find(({ key }) => key === props.of) ?? was, untrack(() => fx().layers.find(({ key }) => key === props.of)!));
    const name = () => nameOf(own().draws);
    const isLowest = () => placeOf(props.of) === 0;
    const to = () => { const now = held(); return now && now.to === placeOf(props.of) && now.key !== props.of ? (placeOf(now.key) < now.to ? "above" : "below") : undefined; };
    return (
      <li role="option" tabindex={-1} aria-label={name()} aria-selected={layer().key === props.of} data-off={own().on ? undefined : ""} data-to={to()} onFocus={() => setLayer(props.of)} onPointerDown={() => setLayer(props.of)}>
        <i class="x-grip" title="Drag to change the order" onPointerDown={(event) => { event.currentTarget.setPointerCapture(event.pointerId); setHeld({ key: props.of, to: placeOf(props.of) }); }}
          onPointerMove={(event) => { const now = held(); if (now) setHeld({ ...now, to: under(event.clientY) }); }}
          onPointerCancel={() => setHeld(undefined)}
          onPointerUp={() => { const now = held(); setHeld(undefined); if (now && now.to !== placeOf(now.key)) move(now.key, now.to); }}>⠿</i>
        <FxFilm layers={[{ ...own(), on: true, level: 100, join: "Normal" }]} />
        <b>{name()}</b>
        <Picker kind="list" label="Mix" options={named(JOINS)} picked={isLowest() ? "Normal" : own().join} {...(isLowest() || moveOf(own()) ? { off: { by: "x-no-mix" } } : {})} onPick={(join) => set({ join: join as Layer["join"] }, props.of)} />
        <span class="x-level"><Fader across label="Intensity" most={100} value={own().level} onChange={(level) => set({ level: Math.round(level) }, props.of)} /></span>
        <button type="button" class="x-on" aria-pressed={own().on} aria-label={`${name()} on`} onClick={() => set({ on: !own().on }, props.of)}>{own().on ? "On" : "Off"}</button>
        <button type="button" class="x-on" aria-label={`Remove the layer ${name()}`} title={fx().layers.length < 2 ? "An FX needs at least 1 layer" : "Remove this layer"} disabled={fx().layers.length < 2} onClick={() => remove(props.of)}>×</button>
      </li>
    );
  };
  return (
    <View name="Layers" reading={`${counted(fx().layers.length, "layer")}, top layer first`} tools={<Button kind="toggle" local label="Add layer" state={isAdding() ? "on" : "off"} onPress={() => { setOpen("fxLibrary", true); setAdding(!isAdding()); }} />}>
      <span id="x-no-mix" hidden>The lowest layer has nothing below it, and a movement has no mix</span>
      <ul class="x-layers" role="listbox" aria-label="Layers" ref={(element) => { list = element; }}>
        <For each={keys()}>{(key) => <Show when={fx().layers.some((each) => each.key === key)}><Row of={key} /></Show>}</For>
      </ul>
    </View>
  );
}
