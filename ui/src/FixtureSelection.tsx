import { createMemo, createSignal, For, Show, type Accessor } from "solid-js";
import type { Engine } from "./engine";
import type { Patched } from "./engine-api";
import type { FixtureLight } from "./output-light";
import { flat, holdsChannel } from "./picture";
import { cssOf } from "./Programmer";
import { Unread } from "./PlaybackControls";
import { fixturesOf, paletteOff, pressFixture, pressGroup, pressPalette, type PaletteOf, type ProgrammerState } from "./selection";
import { Field, PaletteButton, SelectionButton } from "./kit/index";

/**
 * The view Fixture selection: the groups, then the fixtures, with the search at the left (PROGRAMMER-LAYOUT).
 * Each button shows the light of its fixture at the output, and a mark while the programmer holds a value of it. The button of a group shows the light of its first fixture.
 * While the search has a text, the view shows only the groups and the fixtures with that text in their names, and the palettes too. A press on a palette does what its button in the Programmer does.
 */
export function FixtureSelection(props: { engine: Engine; programmer: ProgrammerState; lights: Accessor<ReadonlyMap<number, FixtureLight>> }) {
  const [selection, setSelection] = props.programmer.selection;
  const [search, setSearch] = createSignal("");
  const [reason, setReason] = createSignal("");
  const patch = createMemo(() => props.engine.picture()?.patch ?? []);
  const typed = () => search().trim().toLowerCase();
  const found = <T extends { name: string }>(each: readonly T[] | undefined): T[] => (each ?? []).filter(({ name }) => name.toLowerCase().includes(typed()));
  const groups = createMemo(() => found(props.engine.picture()?.groups));
  const fixtures = createMemo(() => found(patch()));
  const colours = createMemo(() => (typed() === "" ? [] : found(props.engine.picture()?.palettes)));
  const positions = createMemo(() => (typed() === "" ? [] : found(props.engine.picture()?.position_palettes)));
  const lights = createMemo(() => props.engine.picture()?.lights ?? []);
  const channels = createMemo(() => props.engine.picture()?.held_channels ?? []);
  /** The fixtures that the programmer holds a value of: an attribute or a channel. */
  const held = createMemo(() => {
    const numbers = new Set(lights().map(({ light }) => light));
    const lit = ({ first, lights: count }: Patched) => Array.from({ length: count }, (_, at) => first + at).some((light) => numbers.has(light));
    return new Set(patch().filter((each) => lit(each) || holdsChannel(channels(), flat(each), each.channels)).map(({ fixture }) => fixture));
  });
  const press = async (palette: PaletteOf) => setReason(await pressPalette(props.engine, props.programmer, palette));
  return (
    <section aria-label="Fixture selection" class="selection">
      <Field kind="search" label="Search" value={search()} clears saves="each letter" onText={setSearch} />
      <div class="selection-rows">
        <div class="selection-row">
          <div role="group" aria-label="Groups">
            <For each={groups()}>
              {(group) => {
                const members = createMemo(() => fixturesOf(group, patch()));
                const press = () => {
                  setSelection(pressGroup(selection(), group, patch()));
                  props.programmer.grid[1](group.name);
                };
                return <SelectionButton name={group.name} selected={selection().group === group.name} held={members().some((fixture) => held().has(fixture))} light={props.lights().get(members()[0] ?? 0)} onPress={press} />;
              }}
            </For>
          </div>
          <Show when={colours().length + positions().length > 0}>
            <div role="group" aria-label="Palettes">
              <For each={colours()}>
                {({ name, colour }) => <PaletteButton name={name} colour={cssOf(colour)} off={paletteOff(props.engine, props.programmer)} onPress={() => void press({ kind: "colour_palette", name })} />}
              </For>
              <For each={positions()}>
                {({ name }) => <PaletteButton name={name} off={paletteOff(props.engine, props.programmer)} onPress={() => void press({ kind: "position_palette", name })} />}
              </For>
            </div>
          </Show>
        </div>
        <div class="selection-row">
          <div role="group" aria-label="Fixtures">
            <For each={fixtures()}>
              {(each) => {
                const light = () => props.lights().get(each.fixture);
                return <SelectionButton name={each.name} selected={selection().fixtures.includes(each.fixture)} held={held().has(each.fixture)} light={light()} percent={light()?.percent} onPress={() => setSelection(pressFixture(selection(), each.fixture))} />;
              }}
            </For>
          </div>
        </div>
      </div>
      <Show when={reason()}>{(why) => <p class="refusal" role="alert">{why()}</p>}</Show>
      <Unread engine={props.engine} place="Fixture selection" />
    </section>
  );
}
