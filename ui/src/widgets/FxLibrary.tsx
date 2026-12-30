import { createMemo, createSignal, For, Show } from "solid-js";
import { useFabric } from "../fabric/store";
import { createFx, MOVEMENTS, nameOfPattern, type Pattern } from "../fabric/today-fx";
import { View } from "../fabric/View";
import { Field, named, Picker } from "../kit/index";
import { FxFilm } from "./FxFilm";
import "./fx.css";

const KINDS = ["All", "With music", "Without music"] as const;

/** All scripts and shapes as moving pictures. A press puts one into the selected layer. */
export function FxLibrary() {
  const { fx, isAdding, patternOf, pick, scripts } = useFabric().part(createFx);
  const [text, setText] = createSignal("");
  const [kind, setKind] = createSignal<string>(KINDS[0]);
  const isFound = (pattern: Pattern) => { const name = nameOfPattern(pattern).toLowerCase(); return text().toLowerCase().split(/\s+/).every((word) => name.includes(word)); };
  const shapes = createMemo(() => (kind() === "With music" ? [] : (["One colour"] as Pattern[]).filter(isFound)));
  const movements = createMemo(() => (kind() === "With music" ? [] : Object.values(MOVEMENTS).map((shape): Pattern => ({ shape })).filter(isFound)));
  const all = createMemo(() => scripts().map((script) => ({ script })));
  const withMusic = createMemo(() => (kind() === "Without music" ? [] : all().filter(({ script }) => script.music).filter(isFound)));
  const without = createMemo(() => (kind() === "With music" ? [] : all().filter(({ script }) => !script.music).filter(isFound)));
  const found = () => [shapes, movements, withMusic, without].reduce((sum, part) => sum + part().length, 0);
  const now = createMemo(() => { const layer = fx(); const pattern = layer && patternOf(layer); return pattern && nameOfPattern(pattern); });
  const Tile = (props: { of: Pattern }) => {
    const name = nameOfPattern(props.of);
    return (
      <div class="x-tile" data-on={now() === name ? "" : undefined}>
        <button type="button" aria-label={name} aria-pressed={now() === name} title={name} onClick={() => void pick(props.of)}><FxFilm pattern={props.of} /><b>{name}</b></button>
        <button type="button" class="x-plus" data-mouse tabindex={-1} aria-label={`Add ${name} as a layer`} title="Add it as a new layer on top" onClick={() => void pick(props.of, true)}>+</button>
      </div>
    );
  };
  const Part = (props: { name: string; of: readonly Pattern[] }) => (
    <Show when={props.of.length > 0}><section aria-label={props.name}><h3>{props.name}</h3><div class="x-tiles"><For each={props.of}>{(pattern) => <Tile of={pattern} />}</For></div></section></Show>
  );
  return (
    <View name="FX library" reading={isAdding() ? "Press one for the new layer" : text().trim() !== "" || kind() !== KINDS[0] ? String(found()) : ""}>
      <div class="x-library">
        <div class="w-search" data-goal="search">
          <Field kind="search" label="Search" placeholder="Search  ⌘K" value={text()} onText={setText} />
          <Picker kind="cards" label="Music" options={named(KINDS)} picked={kind()} onPick={setKind} />
        </div>
        <div class="x-list">
          <Part name="Shapes" of={shapes()} />
          <Part name="Movement" of={movements()} />
          <Part name="Scripts with music" of={withMusic()} />
          <Part name="Scripts without music" of={without()} />
          <Show when={found() === 0}><p>No result for “{text()}”.</p></Show>
        </div>
      </div>
    </View>
  );
}
