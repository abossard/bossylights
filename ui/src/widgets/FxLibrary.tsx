import { createEffect, createMemo, For, on, Show, type JSX } from "solid-js";
import { fileOf, isFound, isShape, keyOfPattern, LAYER, movement, MOVEMENTS, type Layer, type Pattern } from "../fabric/fx";
import { ButtonsOrList } from "../fabric/SelectAll";
import { useFabric } from "../fabric/store";
import { createFx, FX_KINDS, NO_SEARCH } from "../fabric/today-fx";
import { View } from "../fabric/View";
import { Button, Field, HiddenSelected } from "../kit/index";
import { FxFilm } from "./FxFilm";
import "./fx.css";
import { counted } from "../counted.ts";

/** The 1 function that opens the selector of macOS for scripts. The app gives it to its page. The answer has the name and the text of each file, or it is null after Cancel. */
type Selector = () => Promise<readonly (readonly [name: string, text: string])[] | null>;
const selectorNow = () => (window as Window & { __BOSSYLIGHTS_PICK_SCRIPTS__?: Selector }).__BOSSYLIGHTS_PICK_SCRIPTS__;

/** All scripts and shapes as moving pictures. A press puts one into the selected layer. */
export function FxLibrary() {
  const { part, say } = useFabric();
  const { addScripts, favour, favourites, isAdding, layer, nameOf, of, open, pick, removeStored, scripts, search, setSearch, stored, usesOf } = part(createFx);
  const text = () => search().text;
  const kind = () => search().kind;
  const found = (all: readonly Pattern[]) => all.filter((pattern) => isFound(text(), nameOf(pattern), fileOf({ draws: pattern })));
  const files_ = (is: (file: ReturnType<typeof scripts>[number]) => boolean) => found(scripts().filter(is).map(({ file }): Pattern => ({ Script: file })));
  const isMusic = createMemo(() => new Map(scripts().map(({ file, music }) => [file, music])));
  const fits = (withMusic: boolean) => kind() === "All" || (kind() === "With music") === withMusic;
  const shapes = createMemo(() => (fits(false) ? [...found(["Colour"]), ...files_(({ file }) => isShape(file))] : []));
  const movements = createMemo(() => (fits(false) ? found(Object.values(MOVEMENTS).map(movement)) : []));
  const withMusic = createMemo(() => (fits(true) ? files_(({ music }) => music) : []));
  const without = createMemo(() => (fits(false) ? files_(({ file, music }) => !music && !isShape(file)) : []));
  const stars = createMemo(() => (text() === "" ? [...shapes(), ...movements(), ...withMusic(), ...without()].filter((pattern) => favourites().has(keyOfPattern(pattern))) : []));
  const own = createMemo(() => stored().filter(({ name }) => isFound(text(), name)));
  let list: HTMLDivElement | undefined;
  // A new FX is in view, also when the search does not find it.
  createEffect(on(of, (id) => {
    if (id === undefined) return;
    if (!own().some((each) => each.id === id)) setSearch({ text: "", kind: kind() });
    queueMicrotask(() => list?.querySelector(`[data-fx="${id}"]`)?.scrollIntoView({ block: "nearest" }));
  }, { defer: true }));
  const count = () => [shapes, movements, withMusic, without, own].reduce((sum, part) => sum + part().length, 0);
  const selected = (): readonly (Pattern | number)[] => {
    const now = stored().find(({ id }) => id === of());
    if (now) return [now.id];
    const drawn = keyOfPattern(layer().draws);
    return ["Colour" as const, ...Object.values(MOVEMENTS).map(movement), ...scripts().map(({ file }): Pattern => ({ Script: file }))].filter((pattern) => keyOfPattern(pattern) === drawn);
  };
  const shows = (what: Pattern | number) => (typeof what === "number" ? own().some(({ id }) => id === what) : [shapes, movements, withMusic, without].some((part) => part().some((pattern) => keyOfPattern(pattern) === keyOfPattern(what))));
  const showSelected = () => { setSearch({ text: "", kind: kind() }); if (!selected().every(shows)) setSearch(NO_SEARCH); };
  const isNow = (pattern: Pattern) => keyOfPattern(layer().draws) === keyOfPattern(pattern);
  const layersOf = (draws: Pattern): Pick<Layer, "draws" | "colours" | "join" | "level" | "on">[] => [{ ...LAYER, draws }];
  const Tile = (props: { of: Pattern }) => {
    const name = () => nameOf(props.of);
    const isStar = () => favourites().has(keyOfPattern(props.of));
    return (
      <div class="x-tile" data-on={isNow(props.of) ? "" : undefined} data-music={isMusic().get(fileOf({ draws: props.of }) ?? "") ? "" : undefined}>
        <button type="button" aria-label={name()} aria-pressed={isNow(props.of)} title={name()} onClick={() => pick(props.of)}><FxFilm layers={layersOf(props.of)} /><b>{name()}</b></button>
        <button type="button" class="x-star" data-mouse tabindex={-1} aria-pressed={isStar()} aria-label={`Favourite ${name()}`} title="Also in: widget FX" onClick={() => favour(props.of)}>★</button>
        <button type="button" class="x-plus" data-mouse tabindex={-1} aria-label={`Add ${name()} as a layer`} title="New top layer" onClick={() => pick(props.of, true)}>+</button>
      </div>
    );
  };
  const Section = (props: { name: string; when: boolean; children: JSX.Element }) => <Show when={props.when}><section aria-label={props.name}><h3>{props.name}</h3><div class="x-tiles">{props.children}</div></section></Show>;
  const Part = (props: { name: string; of: readonly Pattern[] }) => <Section name={props.name} when={props.of.length > 0}><For each={props.of}>{(pattern) => <Tile of={pattern} />}</For></Section>;
  let input: HTMLInputElement | undefined;
  const add = () => {
    const files = [...(input!.files ?? [])];
    // The same file can come again.
    input!.value = "";
    void addScripts(files);
  };
  /** The app opens the selector of macOS, which shows only scripts. A browser has its own one. */
  const select = () => {
    const pick = selectorNow();
    if (!pick) return input!.click();
    return void pick().then((files) => files && addScripts(files.map(([name, text]) => new File([text], name)))).catch((error: unknown) => { console.error(error); say("File selector: did not open"); });
  };
  return (
    <View name="FX library" reading={isAdding() ? "New layer: select" : text().trim() !== "" || kind() !== NO_SEARCH.kind ? String(count()) : ""} tools={<Button label="Add script…" onPress={select} />}>
      <input type="file" accept=".js" multiple hidden aria-label="Script files" ref={(element) => { input = element; }} onChange={add} />
      <div class="x-library">
        <div class="w-search" data-goal="search">
          <Field kind="search" label="Search" placeholder="Search  ⌘K" value={text()} onText={(typed) => setSearch({ text: typed, kind: kind() })} />
          <ButtonsOrList name="w-kinds" kind="cards" label="Music" of={FX_KINDS} picked={kind()} onPick={(name) => setSearch({ text: text(), kind: name as typeof FX_KINDS[number] })} />
        </div>
        <div class="x-list" ref={(element) => { list = element; }}>
          <HiddenSelected search={text()} selected={selected()} shows={shows} onClear={showSelected} />
          <Section name="Stored" when={own().length > 0}>
            <For each={own()}>
              {(each) => (
                <div class="x-tile" data-fx={each.id} data-on={of() === each.id ? "" : undefined}>
                  <button type="button" aria-label={each.name} aria-pressed={of() === each.id} title={each.name} onClick={() => open({ of: each.id, fx: each.fx })}><FxFilm layers={each.fx.layers} /><b>{each.name}</b></button>
                  <button type="button" class="x-plus" data-mouse tabindex={-1} aria-label={`Remove ${each.name}`} title={usesOf(each.id) > 0 ? `Used in: ${counted(usesOf(each.id), "cue")}` : "Remove"} onClick={() => void removeStored(each.id)}>×</button>
                </div>
              )}
            </For>
          </Section>
          <Part name="Favourites" of={stars()} />
          <Part name="Shapes" of={shapes()} />
          <Part name="Movement" of={movements()} />
          <Part name="Scripts with music" of={withMusic()} />
          <Part name="Scripts without music" of={without()} />
          <Show when={count() === 0}><p>No results: {text()}</p></Show>
        </div>
      </div>
    </View>
  );
}
