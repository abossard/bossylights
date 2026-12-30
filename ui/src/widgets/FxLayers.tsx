import { createSignal, Index, Show } from "solid-js";
import { useFabric } from "../fabric/store";
import { createFx, cssOf, nameOfPattern, type Fx, type Script } from "../fabric/today-fx";
import { View } from "../fabric/View";
import { Fader, named, Picker } from "../kit/index";
import { FxFilm } from "./FxFilm";
import "./fx.css";

const JOINS: readonly Script["join"][] = ["Normal", "Mask", "Add", "Subtract"];

/** The FX of the cue, the highest layer first. A drag changes their order. */
export function FxLayers() {
  const { at, grab, layers, move, patternOf, set, setLayer, shown, slide } = useFabric().part(createFx);
  let list: HTMLUListElement | undefined;
  /** The layer that he drags, and the place where it goes. */
  const [held, setHeld] = createSignal<{ from: number; to: number }>();
  const high = () => [...layers()].reverse();
  const numberOf = (row: number) => layers().length - row;
  const under = (y: number) => { const rows = [...list!.children]; const row = rows.findIndex((each) => y < each.getBoundingClientRect().bottom); return numberOf(row < 0 ? rows.length - 1 : row); };
  const Row = (props: { fx: Fx; number: number }) => {
    const pattern = () => patternOf(props.fx);
    const name = () => { const now = pattern(); return now ? nameOfPattern(now) : "Script" in props.fx.kind ? props.fx.kind.Script.file : ""; };
    const script = () => ("Script" in props.fx.kind ? props.fx.kind.Script : undefined);
    return (
      <li role="option" tabindex={-1} aria-label={name()} aria-selected={at() === props.number} data-to={held()?.to === props.number && held()?.from !== props.number ? (held()!.from < props.number ? "above" : "below") : undefined}
        onFocus={() => setLayer(props.number)} onPointerDown={() => setLayer(props.number)}>
        <i class="x-grip" title="Drag to change the order" onPointerDown={(event) => { event.currentTarget.setPointerCapture(event.pointerId); setHeld({ from: props.number, to: props.number }); }}
          onPointerMove={(event) => { const now = held(); if (now) setHeld({ ...now, to: under(event.clientY) }); }}
          onPointerCancel={() => setHeld(undefined)}
          onPointerUp={() => { const now = held(); setHeld(undefined); if (now) void move(now.from, now.to); }}>⠿</i>
        <Show when={pattern()} fallback={<i class="x-film" />}>{(now) => <FxFilm pattern={now()} colour={"Colour" in props.fx.kind ? cssOf(props.fx.kind.Colour) : "#f00"} />}</Show>
        <b>{name()}<small>{props.fx.group}</small></b>
        <Show when={script()} fallback={<span />}>
          {(now) => <Picker kind="list" label="Mix" options={named(JOINS)} picked={now().join} onPick={(join) => void set({ Join: join as Script["join"] }, props.number)} />}
        </Show>
        <span class="x-level" onPointerDown={grab}><Fader across label="Size" most={100} value={shown("Size", props.fx.size, props.number)} onChange={(size) => void slide("Size", size, { Size: size }, props.number)} /></span>
      </li>
    );
  };
  return (
    <View name="Layers" reading={layers().length > 0 ? `${layers().length}, the highest first` : ""}>
      <ul class="x-layers" role="listbox" aria-label="Layers" ref={(element) => { list = element; }}>
        <Index each={high()}>{(fx, row) => <Row fx={fx()} number={numberOf(row)} />}</Index>
      </ul>
    </View>
  );
}
