import { For, Show } from "solid-js";
import { createSongDesk } from "../fabric/song";
import { useFabric } from "../fabric/store";
import { ROWS, WHOLE, type PhaseRow, type PhaseStack } from "../fabric/today-song";
import { View } from "../fabric/View";
import { Button, named, Picker } from "../kit/index";
import { StackPicture } from "./StackPicture";
import "./song.css";

const [THIS, ALL] = ["This song", "All songs"];

/** The cue stacks that play in each phase, for this song or for all songs. A cue stack comes here with a drag, or with Add to of the line of actions. */
export function Phases() {
  const fabric = useFabric();
  const song = fabric.part(createSongDesk);
  // The engine has no cue stacks for the full length of all songs.
  const rows = () => (song.isForAll() ? ROWS.filter((row) => row !== WHOLE) : ROWS);
  const says = (row: PhaseRow) => {
    if (row === WHOLE) return "plays below all phases";
    if (!song.open()) return "";
    const count = song.phases().filter(({ label }) => label === row).length;
    return [count > 0 ? `${count} ${row}${count > 1 ? "s" : ""} in this song` : `this song has no ${row}`, song.stacksOf(row, song.isForAll()).some(({ shared }) => shared) ? "cue stacks from All songs" : ""].filter(Boolean).join(" · ");
  };
  const isOn = (row: PhaseRow) => song.runs() && (row === WHOLE ? song.stacksOf(row, false).length > 0 : song.phaseNow()?.label === row);
  const press = (row: PhaseRow) => song.setSelected(song.pickedRow() === row ? undefined : { row });
  const Stack = (props: { row: PhaseRow; stack: PhaseStack }) => {
    const { row, stack } = props;
    return (
      <span class="w-piece" role="group" aria-label={stack.name} data-shared={stack.shared ? "" : undefined} title={stack.shared ? `${stack.name}, in all songs` : stack.name} onPointerDown={(event) => { event.stopPropagation(); if (!(event.target as Element).closest("button")) song.hold(event, stack.stack, () => press(row)); }}>
        <StackPicture stack={stack.stack} />
        <b>{stack.name}</b>
        <Button label={`Remove ${stack.name} from ${row}`} glyph="×" onPress={() => song.takeOut(row, stack)} />
      </span>
    );
  };
  return (
    <View name="Phases" reading="" tools={<Picker kind="segments" label="For which songs" options={named([THIS!, ALL!])} picked={song.isForAll() ? ALL! : THIS!} onPick={(name) => song.setForAll(name === ALL)} />}>
      <div class="w-phases">
        <Show when={song.isBare()}>
          <div class="w-phase-fill" role="group" aria-label="Fill the phases">
            <b>Fill the phases</b>
            <Button label="This song" off={song.open() ? undefined : "Select a song first"} onPress={() => void song.fill(false)} />
            <Button label="All songs" onPress={() => void song.fill(true)} />
            <small>With cue stacks from the page. Or drag one to a phase.</small>
          </div>
        </Show>
        <div class="w-phase-rows" role="listbox" aria-label="Phases">
          <For each={rows()}>
            {(row) => {
              const stacks = () => song.stacksOf(row, song.isForAll());
              return (
                <div class="w-phase-row" role="option" tabindex={-1} aria-label={row} aria-selected={song.pickedRow() === row} data-phase={row} data-drop-row={row} data-over={song.held()?.row === row ? "" : undefined} data-same={song.pickedPhase()?.label === row ? "" : undefined} data-on={isOn(row) ? "" : undefined} data-off={!song.isForAll() && !song.isRowOf(row) ? "" : undefined} onFocus={() => song.setSelected({ row })} onPointerDown={(event) => { if (event.button === 0) press(row); }}>
                  <i class="w-tone" />
                  <header>
                    <b>{row}</b><small>{says(row)}</small>
                    <Show when={!song.isForAll() && row !== WHOLE && song.isOwn(row)}><span onPointerDown={(event) => event.stopPropagation()}><Button label="Reset" says={`Reset ${row}`} title="Use the cue stacks of all songs again" onPress={() => song.reset(row)} /></span></Show>
                  </header>
                  <div class="w-pieces">
                    <For each={stacks()}>{(stack) => <Stack row={row} stack={stack} />}</For>
                    <Show when={song.held()?.row === row}><span class="w-piece" data-ghost=""><b>{song.held()!.name}</b></span></Show>
                    <Show when={stacks().length === 0 && row !== WHOLE}><small>No cue stack</small></Show>
                  </div>
                </div>
              );
            }}
          </For>
        </div>
      </div>
    </View>
  );
}
