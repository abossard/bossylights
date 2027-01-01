import { createMemo, createSignal, For, Show } from "solid-js";
import { ALL, isSame, KINDS, letterOf, modeIn, PANEL, rowsOf, search, sizeIn, type Row } from "../fabric/library";
import { freeName, MADE_HERE } from "../fabric/made";
import { hitOf } from "../fabric/search";
import { ButtonsOrList } from "../fabric/SelectAll";
import { useFabric } from "../fabric/store";
import type { FixtureType } from "../fabric/things";
import { View } from "../fabric/View";
import { Button, Field, Fold, HiddenSelected } from "../kit/index";

/** All fixture types by their makers, and the pixel panel. Fixture details shows the selected one. A drag or a double press adds a fixture. */
export function FixtureLibrary() {
  const { add, change, holdNew, newPanel, openField, pick, picked, recent, types } = useFabric();
  const [text, setText] = createSignal("");
  const [kind, setKind] = createSignal(KINDS[0]!);
  /** The maker that he opened. While he searches, each maker with a result is open. */
  const [opened, setOpened] = createSignal<string | undefined>(MADE_HERE);
  let list: HTMLDivElement | undefined;
  const rows = createMemo(() => rowsOf(types()));
  const found = createMemo(() => search(rows(), text(), kind()));
  const isEmpty = () => text().trim() === "";
  // The texts and the rows are the same ones after each letter, so only the other ones are drawn.
  const rowsBy = createMemo(() => new Map(found().makers.map(({ maker, rows }) => [maker, rows])));
  const makers = createMemo(() => [...rowsBy().keys()]);
  const letters = createMemo(() => [...new Set(makers().map(letterOf))]);
  const used = createMemo(() => (isEmpty() && kind() === ALL ? recent().flatMap((name) => rows().find(({ type }) => isSame(type, name)) ?? []) : []));
  const hit = createMemo(() => hitOf<FixtureType | "panel">(text(), [...(found().panel ? ["panel" as const] : []), ...found().makers.flatMap(({ rows }) => rows.map(({ type }) => type))], (what) => (what === "panel" ? PANEL : what.model)));
  const type = (typed: string) => {
    setText(typed);
    const size = sizeIn(typed);
    if (size) newPanel.setSize(size);
  };
  /** The new type is selected, and the field for its name in Fixture details is open. */
  const make = async () => {
    const name = freeName(types());
    const { why } = await change([{ Do: { MakeType: { name, channels: [{ does: "Dimmer" }] } } }]);
    const made = types().find((type) => type.made !== undefined && type.model === name);
    if (why !== undefined || made === undefined) return;
    type("");
    setKind(ALL);
    setOpened(MADE_HERE);
    pick(made);
    openField("name");
  };
  const isPicked = (what: FixtureType | "panel") => { const now = picked(); return now !== undefined && (now === "panel" || what === "panel" ? now === what : isSame(now.type, what)); };
  const shows = (what: FixtureType | "panel") => (what === "panel" ? found().panel : found().makers.some(({ rows }) => rows.some(({ type }) => isSame(type, what))));
  const selected = (): readonly (FixtureType | "panel")[] => { const now = picked(); return now === undefined ? [] : [now === "panel" ? now : now.type]; };
  const showSelected = () => {
    setText("");
    if (!selected().every(shows)) setKind(ALL);
    const now = picked();
    if (now !== undefined && now !== "panel") setOpened(now.type.maker);
  };
  /** The mode that the search asks for. A type that he selected before keeps its mode. */
  const modeOf = (what: FixtureType | "panel") => (what === "panel" || isPicked(what) ? undefined : modeIn(text(), what));
  const Type = (props: { of: FixtureType | "panel"; name: string; model: string; says: string; kind: string}) => (
    <div class="w-type" role="option" tabindex={-1} aria-label={props.name} aria-selected={isPicked(props.of)} data-hit={hit() === props.of ? "" : undefined} title={props.name} data-kind={props.kind} onFocus={() => pick(props.of, modeOf(props.of))} onPointerDown={(event) => holdNew(props.of, event, modeOf(props.of))} onDblClick={add}>
      <i />
      <b>{props.model}</b>
      <span>{props.says}</span>
    </div>
  );
  const Of = (props: { row: Row; maker?: boolean }) => {
    const { row: { type, kind, sizes }, maker } = props;
    return <Type of={type} name={`${type.maker} ${type.model}`} model={type.model} says={`${maker ? `${type.maker} · ` : ""}${kind} · ${sizes}`} kind={kind} />;
  };
  const Maker = (props: { name: string }) => {
    const { name } = props;
    const isOpen = () => !isEmpty() || opened() === name;
    return (
      <section data-letter={letterOf(name)}>
        <Fold label={name} count={rowsBy().get(name)?.length ?? 0} open={isOpen()} onPress={() => setOpened(opened() === name ? undefined : name)} />
        <Show when={isOpen()}><For each={rowsBy().get(name)}>{(row) => <Of row={row} />}</For></Show>
      </section>
    );
  };
  return (
    <View name="Fixture library" reading={isEmpty() && kind() === ALL ? "" : String(found().count + (isEmpty() || !found().panel ? 0 : 1))} tools={<Button label="New type" onPress={() => void make()} />}>
      <div class="w-library">
        <div class="w-search">
          <div data-goal="search"><Field kind="search" label="Search the library" placeholder="Make, model or 6ch  ⌘K" value={text()} onText={type} /></div>
          <ButtonsOrList name="w-kinds" kind="cards" label="Kind" of={KINDS} picked={kind()} onPick={(name) => setKind(name as typeof KINDS[number])} />
          <HiddenSelected search={text()} selected={selected()} shows={shows} onClear={showSelected} />
        </div>
        <div class="w-types" role="listbox" aria-label="Fixture types" ref={(element) => { list = element; }}>
          <span class="w-new-type"><Button label="New type" onPress={() => void make()} /></span>
          <Show when={found().panel}><Type of="panel" name={PANEL} model={PANEL} says="LED walls, strips and matrices, any size" kind="Panel" /></Show>
          <Show when={used().length > 0}><h4>Recently used</h4><For each={used()}>{(row) => <Of row={row} maker />}</For></Show>
          <For each={makers()}>{(name) => <Maker name={name} />}</For>
          <Show when={found().count === 0 && !found().panel}>
            <p>{types().length === 0 ? "Fixture library: loading" : `No results: ${text()}`}</p>
            <Show when={kind() !== ALL && found().inAll > 0}><Button label={`${found().inAll} ${found().inAll === 1 ? "result" : "results"} in All`} onPress={() => setKind(ALL)} /></Show>
          </Show>
        </div>
        <div class="w-letters" role="group" aria-label="Letters" data-mouse="">
          <For each={letters()}>{(letter) => <Button label={letter} onPress={() => list!.querySelector(`[data-letter="${CSS.escape(letter)}"]`)?.scrollIntoView({ block: "start" })} />}</For>
        </div>
      </div>
    </View>
  );
}
